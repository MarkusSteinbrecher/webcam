#!/usr/bin/env node
// Guard before publishing public/cams.json: fails (exit 1) when the catalogue
// is much smaller than expected or a source has gone missing, so one broken
// harvester cannot publish an empty or partial map. Node 20+, no dependencies.
//
//   node tools/check-catalog.mjs                       # defaults below
//   node tools/check-catalog.mjs --min 10000 --previous https://<site>/cams.json
//
// --file PATH         catalogue to check (default public/cams.json)
// --min N             fewest cameras allowed (default 10000)
// --expect a,b,c      sources that must be present (default: every
//                     `harvest:<source>` script in package.json)
// --previous URL|PATH the last published catalogue; every source in it must
//                     still be present with at least --min-source-ratio of
//                     its cameras. Skipped with a warning when unreachable.
// --min-source-ratio R  default 0.5
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ROOT, USER_AGENT } from './harvest/lib.mjs';

const KINDS = new Set(['image', 'hls', 'youtube', 'iframe', 'page']);

/** Source names from package.json scripts named `harvest:<source>`. */
export function expectedSources(pkg) {
  return Object.keys(pkg?.scripts || {})
    .filter((k) => k.startsWith('harvest:'))
    .map((k) => k.slice('harvest:'.length));
}

const countBySource = (cams) => cams.reduce((a, c) => ((a[c.source] = (a[c.source] || 0) + 1), a), {});

/**
 * @param {{ count?: number, cams?: object[] }} doc  the catalogue
 * @param {{ min?: number, expect?: string[], previous?: { cams?: object[] }|null, minSourceRatio?: number }} opts
 * @returns {{ errors: string[], warnings: string[], bySource: Record<string, number> }}
 */
export function checkCatalog(doc, { min = 10_000, expect = [], previous = null, minSourceRatio = 0.5 } = {}) {
  const errors = [];
  const warnings = [];
  const cams = Array.isArray(doc?.cams) ? doc.cams : null;
  if (!cams) return { errors: ['no cams array'], warnings, bySource: {} };

  if (cams.length < min) errors.push(`only ${cams.length} cameras, expected at least ${min}`);
  if (doc.count !== undefined && doc.count !== cams.length) errors.push(`count says ${doc.count} but there are ${cams.length} cameras`);

  const bySource = countBySource(cams);
  for (const s of expect) if (!bySource[s]) errors.push(`source "${s}" is missing`);

  if (previous?.cams) {
    const before = countBySource(previous.cams);
    for (const [s, n] of Object.entries(before)) {
      const now = bySource[s] || 0;
      if (!now) errors.push(`source "${s}" had ${n} cameras in the previous catalogue and is missing now`);
      else if (now < n * minSourceRatio) errors.push(`source "${s}" fell from ${n} to ${now} cameras`);
    }
  }

  const ids = new Set();
  let dupes = 0;
  let broken = 0;
  let badUrl = 0;
  for (const c of cams) {
    if (ids.has(c.id)) dupes++;
    ids.add(c.id);
    if (!c.id || !c.source || !KINDS.has(c.kind) || typeof c.url !== 'string' || !Number.isFinite(c.lat) || !Number.isFinite(c.lon)) broken++;
    else if (!/^https?:\/\//i.test(c.url)) badUrl++;
  }
  if (dupes) errors.push(`${dupes} duplicate ids`);
  if (broken) errors.push(`${broken} cameras miss id, source, kind, url or coordinates`);
  if (badUrl) warnings.push(`${badUrl} cameras have a URL that is not absolute http(s)`);
  return { errors, warnings, bySource };
}

async function loadJson(where) {
  if (/^https?:\/\//.test(where)) {
    const res = await fetch(where, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
    return res.json();
  }
  return JSON.parse(await readFile(resolve(where), 'utf8'));
}

async function main() {
  const argv = process.argv.slice(2);
  const opts = { file: resolve(ROOT, 'public/cams.json'), min: 10_000, expect: null, previous: null, minSourceRatio: 0.5 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const v = () => {
      if (i + 1 >= argv.length) throw new Error(`${a} needs a value`);
      return argv[++i];
    };
    if (a === '--file') opts.file = resolve(v());
    else if (a === '--min') opts.min = Number(v());
    else if (a === '--expect') opts.expect = v().split(',').map((s) => s.trim()).filter(Boolean);
    else if (a === '--previous') opts.previous = v();
    else if (a === '--min-source-ratio') opts.minSourceRatio = Number(v());
    else throw new Error(`unknown argument "${a}"`);
  }
  if (!Number.isFinite(opts.min) || !Number.isFinite(opts.minSourceRatio)) throw new Error('--min and --min-source-ratio need numbers');

  const doc = JSON.parse(await readFile(opts.file, 'utf8'));
  const expect = opts.expect ?? expectedSources(JSON.parse(await readFile(resolve(ROOT, 'package.json'), 'utf8')));
  const warnings = [];
  let previous = null;
  if (opts.previous) {
    try {
      previous = await loadJson(opts.previous);
    } catch (e) {
      warnings.push(`previous catalogue not available (${opts.previous}: ${e.message}); skipping the comparison`);
    }
  }

  const result = checkCatalog(doc, { min: opts.min, expect, previous, minSourceRatio: opts.minSourceRatio });
  warnings.push(...result.warnings);
  const gha = !!process.env.GITHUB_ACTIONS;
  console.log(`check-catalog: ${doc.cams?.length ?? 0} cameras; ${Object.entries(result.bySource).map(([s, n]) => `${s} ${n}`).join(', ')}`);
  if (previous?.cams) console.log(`  previous: ${previous.cams.length} cameras`);
  for (const w of warnings) console.log(gha ? `::warning::check-catalog: ${w}` : `  warning: ${w}`);
  for (const e of result.errors) console.log(gha ? `::error::check-catalog: ${e}` : `  error: ${e}`);
  if (result.errors.length) process.exitCode = 1;
  else console.log('check-catalog: ok');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((e) => {
    console.error(`check-catalog: ${e.message}`);
    process.exit(1);
  });
}
