// Turn "page" cameras into something the site can show in place.
//
// Many sources (OpenStreetMap above all) give the page a camera is on, not the
// picture. Two ways out, both applied by tools/build-catalog.mjs:
//
// 1. HOST_RULES, offline: hosts whose image URL follows from the page URL, and
//    player pages their operator offers for embedding (-> `iframe`).
// 2. data/resolved.json, written by running this file: every remaining page
//    URL is fetched once. If it answers with an image it IS the camera image
//    (-> `image`). If it is HTML with an og:image, that picture becomes the
//    `thumbnail` shown on the link-out card.
//
//   node tools/resolve.mjs [--sample N] [--source NAME] [--host HOST] [--concurrency N]
//
// Polite by design: one GET per camera, 2 at a time per host, 250 ms apart.
// Hosts that answer with a bot challenge are left alone.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, USER_AGENT } from './harvest/lib.mjs';
import { hostOf, looksLikeImage, runPool, sample } from './probe.mjs';

export const RESOLVED_FILE = resolve(ROOT, 'data/resolved.json');

const bare = (host) => host.replace(/^(www|m)\./, '');

/**
 * Offline rules. Each takes the page URL and returns { kind, url, refresh? }
 * or null. Add a host only after checking the result first-hand.
 */
export const HOST_RULES = {
  // Same software on both: /webcam/<name>/ -> /webcam/<name>/current/1200.jpg
  'foto-webcam.eu': (u) => {
    const m = /^\/webcam\/([^/]+)\/?$/.exec(u.pathname);
    return m && { kind: 'image', url: `https://www.foto-webcam.eu/webcam/${m[1]}/current/1200.jpg`, refresh: 600 };
  },
  // Caltrans: /vm/loc/<district>/<name>.htm -> /data/<district>/cctv/image/<name>/<name>.jpg
  'cwwp2.dot.ca.gov': (u) => {
    const m = /^\/vm\/loc\/(d\d+)\/([^/.]+)\.htm$/.exec(u.pathname);
    return m && { kind: 'image', url: `https://cwwp2.dot.ca.gov/data/${m[1]}/cctv/image/${m[2]}/${m[2]}.jpg`, refresh: 120 };
  },
  // Operator players made to be embedded.
  'webtv.feratel.com': (u) => {
    const cam = u.searchParams.get('cam');
    return cam && /^\d+$/.test(cam) ? { kind: 'iframe', url: `https://webtv.feratel.com/webtv/?cam=${cam}` } : null;
  },
};

/** Roundshot panoramas: <customer>.roundshot.com/<camera>/ is an embeddable player. */
function roundshot(u) {
  if (!u.hostname.endsWith('.roundshot.com')) return null;
  const m = /^\/([^/]+)\/?$/.exec(u.pathname);
  return m ? { kind: 'iframe', url: `https://${u.hostname}/${m[1]}/` } : null;
}

export function hostRule(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  const rule = HOST_RULES[bare(u.hostname)];
  return (rule && rule(u)) || roundshot(u) || null;
}

/** og:image (or twitter:image) of an HTML page, as an absolute https URL. */
export function ogImage(html, base) {
  const tag =
    /<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*>/i.exec(html)?.[0] ?? '';
  const raw = /content=["']([^"']+)["']/i.exec(tag)?.[1];
  if (!raw) return null;
  try {
    const u = new URL(raw.replace(/&amp;/g, '&'), base);
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

/** A site-wide share picture rather than a camera view, judged by its name. */
export const looksLikeLogo = (url) =>
  /logo|og[-_]?image|opengraph|share|social|default|placeholder|favicon|icon|banner|header|brand/i.test(new URL(url).pathname);

/**
 * Drop og:images that several cameras of one host share: that is the site's
 * share picture, not a view. `found` maps id -> { thumbnail, host }.
 */
export function dropSharedThumbnails(found, max = 2) {
  const count = new Map();
  for (const r of Object.values(found)) {
    if (r.thumbnail) count.set(r.thumbnail, (count.get(r.thumbnail) || 0) + 1);
  }
  for (const r of Object.values(found)) if (r.thumbnail && count.get(r.thumbnail) > max) delete r.thumbnail;
  return found;
}

export function loadResolved(file = RESOLVED_FILE) {
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

/**
 * Apply a host rule or a stored result to one camera. Stored results only
 * count while the camera still has the URL they were made from.
 */
export function resolveCam(c, resolved) {
  if (c.kind !== 'page') return c;
  const rule = hostRule(c.url);
  if (rule) return { ...c, ...rule, homepage: c.homepage || c.url };
  const r = resolved?.cams?.[c.id];
  if (!r || r.from !== c.url) return c;
  if (r.kind === 'image') return { ...c, kind: 'image', homepage: c.homepage || c.url };
  if (r.thumbnail && !c.thumbnail) return { ...c, thumbnail: r.thumbnail };
  return c;
}

async function readText(body, max) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let out = '';
  try {
    while (out.length < max) {
      const { done, value } = await reader.read();
      if (done) break;
      out += dec.decode(value, { stream: true });
      if (/<\/head>/i.test(out)) break;
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return out;
}

/** One GET: is this URL an image, or a page with a usable og:image? */
export async function sniff(url, timeoutMs = 12_000) {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,image/*;q=0.9,*/*;q=0.5' },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    res.body?.cancel().catch(() => {});
    return { status: res.status };
  }
  const type = (res.headers.get('content-type') || '').toLowerCase();
  if (type.startsWith('image/') || type.startsWith('multipart/x-mixed-replace')) {
    res.body?.cancel().catch(() => {});
    return { kind: 'image' };
  }
  if (!type.includes('html')) {
    const head = new Uint8Array(await res.arrayBuffer().catch(() => new ArrayBuffer(0))).slice(0, 16);
    return looksLikeImage(head) ? { kind: 'image' } : {};
  }
  const html = await readText(res.body, 200_000);
  const img = ogImage(html, res.url);
  return img && !looksLikeLogo(img) ? { thumbnail: img } : {};
}

async function main() {
  const args = process.argv.slice(2);
  const opt = (name) => {
    const i = args.indexOf(`--${name}`);
    return i >= 0 ? args[i + 1] : undefined;
  };
  const catalog = JSON.parse(readFileSync(resolve(ROOT, 'public/cams.json'), 'utf8'));
  // Sources whose pages sit behind a bot challenge: asking is pointless and rude.
  const SKIP_SOURCES = new Set(['quebec511']);
  let targets = catalog.cams.filter((c) => c.kind === 'page' && !SKIP_SOURCES.has(c.source) && !hostRule(c.url));
  if (opt('source')) targets = targets.filter((c) => c.source === opt('source'));
  if (opt('host')) targets = targets.filter((c) => bare(hostOf(c.url) || '') === opt('host'));
  if (opt('sample')) targets = sample(targets, Number(opt('sample')));

  const prev = loadResolved()?.cams ?? {};
  const found = {};
  const tally = { image: 0, thumbnail: 0, nothing: 0, error: 0 };
  const errors = {};
  let done = 0;
  await runPool(
    targets,
    async (c) => {
      try {
        const r = await sniff(c.url);
        if (r.kind) (found[c.id] = { from: c.url, kind: r.kind }), tally.image++;
        else if (r.thumbnail) (found[c.id] = { from: c.url, thumbnail: r.thumbnail }), tally.thumbnail++;
        else if (r.status) (errors[`http ${r.status}`] = (errors[`http ${r.status}`] || 0) + 1), tally.error++;
        else tally.nothing++;
      } catch (e) {
        const label = e.name === 'TimeoutError' ? 'timeout' : e.cause?.code || e.name;
        errors[label] = (errors[label] || 0) + 1;
        tally.error++;
      }
      if (++done % 500 === 0) console.log(`  ${done}/${targets.length}`);
    },
    { concurrency: Number(opt('concurrency') || 24), perHost: 2, hostDelayMs: 250, keyOf: (c) => hostOf(c.url) },
  );

  // Keep earlier results for cameras not asked this time; drop ids no longer in the catalogue.
  const asked = new Set(targets.map((c) => c.id));
  const ids = new Set(catalog.cams.map((c) => c.id));
  const cams = {};
  for (const [id, r] of Object.entries(prev)) if (ids.has(id) && !asked.has(id)) cams[id] = r;
  Object.assign(cams, found);
  dropSharedThumbnails(cams);
  for (const [id, r] of Object.entries(cams)) if (!r.kind && !r.thumbnail) delete cams[id];

  const sorted = Object.fromEntries(Object.entries(cams).sort(([a], [b]) => a.localeCompare(b)));
  const lines = Object.entries(sorted).map(([id, r]) => `  ${JSON.stringify(id)}: ${JSON.stringify(r)}`);
  writeFileSync(
    RESOLVED_FILE,
    `{\n "checked": ${JSON.stringify(new Date().toISOString())},\n "cams": {\n${lines.join(',\n')}\n }\n}\n`,
  );
  const all = Object.values(sorted);
  console.log(`resolve: asked ${targets.length} page cameras`);
  console.log(`  this run: image ${tally.image}, og:image ${tally.thumbnail}, nothing ${tally.nothing}, error ${tally.error}`);
  console.log(`  errors: ${Object.entries(errors).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, n]) => `${k} ${n}`).join(', ') || '—'}`);
  console.log(`  data/resolved.json: ${all.filter((r) => r.kind).length} images, ${all.filter((r) => r.thumbnail).length} thumbnails`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) await main();
