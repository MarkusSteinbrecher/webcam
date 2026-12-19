#!/usr/bin/env node
// Health probe: checks that each camera in public/cams.json still answers, and
// keeps a small failure record in data/health.json that tools/build-catalog.mjs
// reads to drop cameras that failed several runs in a row. Node 20+, no
// dependencies.
//
//   npm run probe                          # every camera (meant for CI)
//   npm run probe -- --sample 300          # random 300, for local checks
//   npm run probe -- --source osm --kind hls --concurrency 8
//
// Flags: --sample N, --source NAME, --kind KIND, --concurrency N (default 16),
// --per-host N (default 2), --host-delay MS (default 250), --timeout MS
// (default 10000), --budget SECONDS (stop starting new checks after this),
// --max-dead-ratio R (default 0.5), --catalog PATH, --health PATH.
//
// data/health.json: { checked, cams: { <id>: { fails, last } } }. Only failing
// cameras are stored. A failed check increments `fails`, a good one removes
// the entry, an inconclusive one ("unknown": bot walls, YouTube) leaves it as
// it is. Cameras not checked this run keep their entry.
//
// Cameras the build already dropped for failing are still checked, by looking
// them up in data/raw/*.json, so that one that comes back returns to the map.
//
// Circuit breaker: when more than --max-dead-ratio of the conclusive checks
// fail (a runner without network, a DNS outage) the health file is not
// written and the probe exits with code 3.
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { RAW_DIR, ROOT, USER_AGENT } from './harvest/lib.mjs';

// ─── Pure functions (tested in tools/probe.test.mjs) ──────────────────────

/** HTTP statuses that mean "a bot was turned away", not "the camera is gone". */
const UNKNOWN_STATUS = new Set([401, 403, 429, 999]);

/** TLS errors where browsers usually succeed (they fetch missing intermediates). */
const UNKNOWN_TLS = new Set(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY']);

const startsWith = (bytes, sig) => sig.every((b, i) => b === null || bytes[i] === b);

/** True when the first bytes look like a JPEG, PNG, GIF or WebP. */
export function looksLikeImage(head) {
  if (!head || head.length < 4) return false;
  return (
    startsWith(head, [0xff, 0xd8, 0xff]) ||
    startsWith(head, [0x89, 0x50, 0x4e, 0x47]) ||
    startsWith(head, [0x47, 0x49, 0x46, 0x38]) ||
    (startsWith(head, [0x52, 0x49, 0x46, 0x46]) && startsWith(head.subarray(8), [0x57, 0x45, 0x42, 0x50]))
  );
}

/** True when the first bytes start an HLS playlist (BOM and whitespace allowed). */
export function looksLikeM3u8(head) {
  if (!head) return false;
  const text = new TextDecoder().decode(head).replace(/^\uFEFF/, '').trimStart();
  return text.startsWith('#EXTM3U');
}

/**
 * Classify an HTTP response for one camera kind.
 * @param {string} kind  image | hls | page | iframe | youtube
 * @param {{ status: number, contentType?: string|null, head?: Uint8Array, cfMitigated?: string|null }} res
 * @returns {{ status: 'ok'|'dead'|'unknown', detail: string }}
 */
export function classifyResponse(kind, { status, contentType, head, cfMitigated }) {
  const ct = (contentType || '').split(';')[0].trim().toLowerCase();
  if (kind === 'youtube') return { status: 'unknown', detail: 'skipped' };
  if (UNKNOWN_STATUS.has(status)) return { status: 'unknown', detail: `http ${status}` };
  if (status === 503 && cfMitigated) return { status: 'unknown', detail: 'http 503 challenge' };

  if (kind === 'page' || kind === 'iframe') {
    return status < 400 ? { status: 'ok', detail: `http ${status}` } : { status: 'dead', detail: `http ${status}` };
  }

  if (status < 200 || status >= 300) return { status: 'dead', detail: `http ${status}` };

  if (kind === 'image') {
    if (ct.startsWith('image/') || ct === 'multipart/x-mixed-replace') {
      if (head && head.length === 0) return { status: 'dead', detail: 'empty body' };
      return { status: 'ok', detail: ct };
    }
    if (looksLikeImage(head)) return { status: 'ok', detail: `image bytes as ${ct || 'no type'}` };
    return { status: 'dead', detail: `not an image: ${ct || 'no type'}` };
  }

  if (kind === 'hls') {
    if (looksLikeM3u8(head)) return { status: 'ok', detail: 'm3u8' };
    return { status: 'dead', detail: `not a playlist: ${ct || 'no type'}` };
  }

  return { status: 'unknown', detail: `unhandled kind ${kind}` };
}

/** Short, groupable label for a network error. */
export function errorLabel(err) {
  if (!err) return 'error';
  if (err.name === 'TimeoutError') return 'timeout';
  const code = err.cause?.code || err.code || err.cause?.cause?.code;
  switch (code) {
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'dns';
    case 'ECONNREFUSED':
      return 'refused';
    case 'ECONNRESET':
    case 'UND_ERR_SOCKET':
      return 'reset';
    case 'UND_ERR_CONNECT_TIMEOUT':
    case 'ETIMEDOUT':
      return 'timeout';
    case 'EHOSTUNREACH':
    case 'ENETUNREACH':
      return 'unreachable';
    case 'ERR_INVALID_URL':
      return 'invalid url';
  }
  if (code && /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO|ALTNAME|EPROTO/i.test(code)) return `tls ${code}`;
  if (code) return String(code);
  return String(err.cause?.message || err.message || err).slice(0, 80);
}

/** Classify a thrown fetch error. Incomplete TLS chains are "unknown": browsers cope. */
export function classifyError(err) {
  const code = err?.cause?.code || err?.code;
  const detail = errorLabel(err);
  if (UNKNOWN_TLS.has(code)) return { status: 'unknown', detail };
  return { status: 'dead', detail };
}

/**
 * Merge one run's results into the previous health state.
 * @param {{ cams?: Record<string, {fails: number, last: string}> }|null} prev
 * @param {Map<string, {status: string, detail: string}>} results  only the cameras checked this run
 * @param {{ known?: Set<string>|null, checked?: string }} opts  known: every id that still exists
 *   (null: don't prune)
 */
export function mergeHealth(prev, results, { known = null, checked = new Date().toISOString() } = {}) {
  const cams = {};
  for (const [id, entry] of Object.entries(prev?.cams || {})) {
    if (known && !known.has(id)) continue;
    cams[id] = { fails: Number(entry.fails) || 0, last: String(entry.last ?? '') };
  }
  for (const [id, r] of results) {
    if (r.status === 'ok') delete cams[id];
    else if (r.status === 'dead') cams[id] = { fails: (cams[id]?.fails || 0) + 1, last: r.detail };
  }
  const sorted = {};
  for (const id of Object.keys(cams).sort()) sorted[id] = cams[id];
  return { checked, cams: sorted };
}

/** One entry per line, sorted ids: small, stable diffs. */
export function formatHealth(doc) {
  const ids = Object.keys(doc.cams);
  const lines = ids.map((id, i) => `  ${JSON.stringify(id)}: ${JSON.stringify(doc.cams[id])}${i < ids.length - 1 ? ',' : ''}`);
  return `{\n "checked": ${JSON.stringify(doc.checked)},\n "cams": {${ids.length ? `\n${lines.join('\n')}\n ` : ''}}\n}\n`;
}

/** Host (with port) used for the per-host limit; null for an unusable URL. */
export function hostOf(url) {
  try {
    const u = new URL(url);
    return /^https?:$/.test(u.protocol) ? u.host.toLowerCase() : null;
  } catch {
    return null;
  }
}

export function sample(list, n, random = Math.random) {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

// ─── Network ──────────────────────────────────────────────────────────────

const ACCEPT = {
  image: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8,*/*;q=0.5',
  hls: 'application/vnd.apple.mpegurl,application/x-mpegurl,*/*;q=0.5',
  page: 'text/html,application/xhtml+xml,*/*;q=0.8',
  iframe: 'text/html,application/xhtml+xml,*/*;q=0.8',
};

async function readHead(body, n) {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (size < n) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.length;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(size);
  let o = 0;
  for (const c of chunks) out.set(c, o), (o += c.length);
  return out;
}

/** GET a camera URL, read only as much as is needed to classify it. */
async function fetchOnce(url, kind, timeoutMs) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(new DOMException('probe timeout', 'TimeoutError')), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: ACCEPT[kind] || '*/*' },
      redirect: 'follow',
      signal: ac.signal,
    });
    const wantBody = res.ok && (kind === 'image' || kind === 'hls');
    const head = wantBody ? await readHead(res.body, kind === 'hls' ? 512 : 16) : undefined;
    if (!wantBody) res.body?.cancel().catch(() => {});
    return classifyResponse(kind, {
      status: res.status,
      contentType: res.headers.get('content-type'),
      head,
      cfMitigated: res.headers.get('cf-mitigated'),
    });
  } finally {
    clearTimeout(timer);
    ac.abort();
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Check one camera; one retry on a network error. */
export async function probeCam(cam, { timeoutMs = 10_000 } = {}) {
  if (cam.kind === 'youtube') return { status: 'unknown', detail: 'skipped' };
  if (!hostOf(cam.url)) return { status: 'dead', detail: 'invalid url' };
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchOnce(cam.url, cam.kind, timeoutMs);
    } catch (err) {
      if (attempt >= 1) return classifyError(err);
      await sleep(1000);
    }
  }
}

/**
 * Run `worker` over `items` with a global limit and a per-host limit, spacing
 * request starts on one host by `hostDelayMs`. Hosts with the longest queues
 * go first, since they decide how long the run takes. After `deadline`
 * (epoch ms) no new work starts; returns the number of items left unstarted.
 */
export function runPool(items, worker, { concurrency = 16, perHost = 2, hostDelayMs = 250, keyOf, deadline = Infinity }) {
  const queues = new Map();
  for (const it of items) {
    const k = keyOf(it) ?? '';
    if (!queues.has(k)) queues.set(k, []);
    queues.get(k).push(it);
  }
  let hosts = [...queues.keys()].sort((a, b) => queues.get(b).length - queues.get(a).length);
  const state = new Map(hosts.map((h) => [h, { active: 0, nextAt: 0 }]));
  let active = 0;
  let unstarted = 0;
  let timer = null;

  return new Promise((resolveAll) => {
    const pump = () => {
      if (timer) clearTimeout(timer), (timer = null);
      const now = Date.now();
      if (now >= deadline) {
        unstarted += hosts.reduce((n, h) => n + queues.get(h).length, 0);
        hosts = [];
        if (active === 0) resolveAll(unstarted);
        return;
      }
      let wakeAt = Infinity;
      for (let i = 0; i < hosts.length && active < concurrency; i++) {
        const h = hosts[i];
        const q = queues.get(h);
        const st = state.get(h);
        while (q.length && st.active < perHost && active < concurrency) {
          if (st.nextAt > now) {
            wakeAt = Math.min(wakeAt, st.nextAt);
            break;
          }
          const it = q.shift();
          st.active++;
          active++;
          st.nextAt = now + hostDelayMs;
          Promise.resolve()
            .then(() => worker(it))
            .catch(() => {})
            .finally(() => {
              st.active--;
              active--;
              pump();
            });
        }
      }
      hosts = hosts.filter((h) => queues.get(h).length);
      if (!hosts.length && active === 0) return resolveAll(unstarted);
      if (active < concurrency && wakeAt < Infinity) timer = setTimeout(pump, Math.max(1, wakeAt - now));
    };
    pump();
  });
}

// ─── CLI ──────────────────────────────────────────────────────────────────

function parseArgs(argv) {
  const opts = {
    sample: 0,
    source: null,
    kind: null,
    concurrency: 16,
    perHost: 2,
    hostDelay: 250,
    timeout: 10_000,
    budget: 0,
    maxDeadRatio: 0.5,
    catalog: resolve(ROOT, 'public/cams.json'),
    health: resolve(ROOT, 'data/health.json'),
  };
  const num = (v, name) => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) throw new Error(`${name} needs a number, got "${v}"`);
    return n;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--sample') opts.sample = num(v(), a);
    else if (a === '--source') opts.source = v();
    else if (a === '--kind') opts.kind = v();
    else if (a === '--concurrency') opts.concurrency = Math.max(1, num(v(), a));
    else if (a === '--per-host') opts.perHost = Math.max(1, num(v(), a));
    else if (a === '--host-delay') opts.hostDelay = num(v(), a);
    else if (a === '--timeout') opts.timeout = Math.max(1000, num(v(), a));
    else if (a === '--budget') opts.budget = num(v(), a);
    else if (a === '--max-dead-ratio') opts.maxDeadRatio = num(v(), a);
    else if (a === '--catalog') opts.catalog = resolve(v());
    else if (a === '--health') opts.health = resolve(v());
    else if (a === '-h' || a === '--help') {
      console.log(
        'usage: node tools/probe.mjs [--sample N] [--source NAME] [--kind KIND] [--concurrency N]\n' +
          '         [--per-host N] [--host-delay MS] [--timeout MS] [--budget SECONDS]\n' +
          '         [--max-dead-ratio R] [--catalog PATH] [--health PATH]',
      );
      process.exit(0);
    } else throw new Error(`unknown argument "${a}"`);
  }
  return opts;
}

const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
};

/** Every camera the harvesters know about, by id (null when data/raw is missing). */
async function loadKnown() {
  const files = (await readdir(RAW_DIR).catch(() => [])).filter((f) => f.endsWith('.json'));
  if (!files.length) return null;
  const known = new Map();
  for (const c of await readJson(resolve(ROOT, 'data/curated.json'), [])) known.set(c.id, { ...c, source: 'curated' });
  for (const f of files) {
    const doc = await readJson(resolve(RAW_DIR, f), null);
    for (const c of doc?.cams || []) if (!known.has(c.id)) known.set(c.id, { ...c, source: doc.source });
  }
  return known;
}

const tally = (rows, key) => {
  const t = {};
  for (const r of rows) {
    const k = r[key] ?? '—';
    t[k] ??= { ok: 0, dead: 0, unknown: 0 };
    t[k][r.status]++;
  }
  return Object.entries(t).sort((a, b) => b[1].ok + b[1].dead + b[1].unknown - (a[1].ok + a[1].dead + a[1].unknown));
};

const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '—');

function printSummary(rows, seconds, left) {
  const line = (name, t) => {
    const total = t.ok + t.dead + t.unknown;
    return `  ${name.padEnd(16)} ${String(total).padStart(6)}   ok ${String(t.ok).padStart(5)}   dead ${String(t.dead).padStart(5)} (${pct(t.dead, t.ok + t.dead)} of conclusive)   unknown ${String(t.unknown).padStart(5)}`;
  };
  const all = { ok: 0, dead: 0, unknown: 0 };
  for (const r of rows) all[r.status]++;
  console.log(`\nprobe: ${rows.length} checked in ${Math.round(seconds)} s${left ? `, ${left} not started (budget)` : ''}`);
  console.log(line('all', all));
  console.log('by source:');
  for (const [k, t] of tally(rows, 'source')) console.log(line(k, t));
  console.log('by kind:');
  for (const [k, t] of tally(rows, 'kind')) console.log(line(k, t));

  const top = (list, n) =>
    Object.entries(list.reduce((a, x) => ((a[x] = (a[x] || 0) + 1), a), {}))
      .sort((a, b) => b[1] - a[1])
      .slice(0, n);
  const dead = rows.filter((r) => r.status === 'dead');
  const unknown = rows.filter((r) => r.status === 'unknown' && r.detail !== 'skipped');
  console.log('most common failures:');
  for (const [k, n] of top(dead.map((r) => r.detail), 10)) console.log(`  ${String(n).padStart(5)}  ${k}`);
  if (unknown.length) {
    console.log('most common inconclusive:');
    for (const [k, n] of top(unknown.map((r) => r.detail), 6)) console.log(`  ${String(n).padStart(5)}  ${k}`);
  }
  console.log('hosts with most failures:');
  for (const [k, n] of top(dead.map((r) => r.host ?? 'invalid url'), 8)) console.log(`  ${String(n).padStart(5)}  ${k}`);
  return all;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const catalog = await readJson(opts.catalog, null);
  if (!catalog?.cams) throw new Error(`${opts.catalog} not found or has no cams; run npm run catalog first`);
  const prev = await readJson(opts.health, { cams: {} });
  const known = await loadKnown();

  // The catalogue, plus cameras the build dropped for failing: they are still
  // checked so they can come back.
  const inCatalog = new Set(catalog.cams.map((c) => c.id));
  let targets = [...catalog.cams];
  if (known) for (const id of Object.keys(prev.cams || {})) if (!inCatalog.has(id) && known.has(id)) targets.push(known.get(id));
  if (opts.source) targets = targets.filter((c) => c.source === opts.source);
  if (opts.kind) targets = targets.filter((c) => c.kind === opts.kind);
  // Shuffled even without --sample, so a run cut short by --budget leaves
  // different cameras unchecked each time.
  targets = sample(targets, opts.sample || targets.length);

  const ids = known ? new Set([...inCatalog, ...known.keys()]) : null;
  if (!known) console.log('probe: data/raw/ is empty, so no health entries are pruned this run');
  console.log(
    `probe: ${targets.length} cameras on ${new Set(targets.map((c) => hostOf(c.url))).size} hosts ` +
      `(concurrency ${opts.concurrency}, ${opts.perHost} per host, ${opts.hostDelay} ms apart, timeout ${opts.timeout} ms)`,
  );

  const started = Date.now();
  const deadline = opts.budget ? started + opts.budget * 1000 : Infinity;
  const results = new Map();
  const rows = [];
  let done = 0;
  // YouTube needs an API key to check; record it as unknown without a request.
  for (const cam of targets.filter((c) => c.kind === 'youtube')) {
    const r = { status: 'unknown', detail: 'skipped' };
    results.set(cam.id, r);
    rows.push({ ...r, source: cam.source, kind: cam.kind, host: hostOf(cam.url) });
    done++;
  }
  const progress = setInterval(() => console.log(`  … ${done}/${targets.length}`), 30_000);
  const left = await runPool(
    targets.filter((c) => c.kind !== 'youtube'),
    async (cam) => {
      const r = await probeCam(cam, { timeoutMs: opts.timeout });
      results.set(cam.id, r);
      rows.push({ ...r, source: cam.source, kind: cam.kind, host: hostOf(cam.url) });
      done++;
    },
    {
      concurrency: opts.concurrency,
      perHost: opts.perHost,
      hostDelayMs: opts.hostDelay,
      keyOf: (cam) => hostOf(cam.url),
      deadline,
    },
  );
  clearInterval(progress);

  const all = printSummary(rows, (Date.now() - started) / 1000, left);
  const conclusive = all.ok + all.dead;
  if (conclusive >= 50 && all.dead / conclusive > opts.maxDeadRatio) {
    const msg = `probe: ${pct(all.dead, conclusive)} of conclusive checks failed (limit ${pct(opts.maxDeadRatio, 1)}); not writing ${opts.health}`;
    console.log(process.env.GITHUB_ACTIONS ? `::warning::${msg}` : msg);
    process.exitCode = 3;
    return;
  }

  const next = mergeHealth(prev, results, { known: ids });
  await mkdir(dirname(opts.health), { recursive: true });
  await writeFile(opts.health, formatHealth(next));
  const failing = Object.values(next.cams);
  console.log(
    `\n${opts.health.replace(ROOT + '/', '')}: ${failing.length} failing cameras ` +
      `(${failing.filter((e) => e.fails >= 3).length} with 3+ consecutive failures)`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(`probe: ${e.message}`);
    process.exit(1);
  });
}
