// Merge data/curated.json and data/raw/*.json into public/cams.json.
// Curated cams win; after that sources win in SOURCE_ORDER. Two records are
// the same camera when they share a URL (ignoring scheme, "www." and a
// trailing slash).
//
// Steps: merge and de-duplicate -> drop dead cameras (data/health.json, see
// tools/health-filter.mjs) -> enrich (country, name, place, category; see
// tools/enrich.mjs) -> write public/cams.json and print stats.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { CREDITS, enrichAll, loadGeo } from './enrich.mjs';
import { RAW_DIR, ROOT } from './harvest/lib.mjs';
import { dropDead, loadHealth, MAX_FAILS } from './health-filter.mjs';
import { loadResolved, resolveCam } from './resolve.mjs';

const SOURCE_ORDER = ['nps', 'digitraffic', 'quebec511', 'osm', 'wikidata', 'opentrafficcam'];

const readJson = async (file, fallback) => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw e;
  }
};

const urlKey = (url) =>
  url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '')
    .toLowerCase();

const sources = {};
let cams = [];
const byUrl = new Map();
const ids = new Set();
const dropped = {};

// Host rules and data/resolved.json turn page links into images or embeds.
const resolved = loadResolved();
let converted = 0;

function add(c, source) {
  const before = c.kind;
  c = resolveCam(c, resolved);
  if (c.kind !== before) converted++;
  const key = urlKey(c.url);
  if (byUrl.has(key) || ids.has(c.id)) {
    dropped[source] = (dropped[source] || 0) + 1;
    return;
  }
  byUrl.set(key, c);
  ids.add(c.id);
  cams.push({ ...c, source });
}

const curated = await readJson(resolve(ROOT, 'data/curated.json'), []);
if (curated.length) sources.curated = { count: curated.length };
for (const c of curated) add(c, 'curated');

const files = (await readdir(RAW_DIR).catch(() => [])).filter((f) => f.endsWith('.json'));
const rank = (f) => {
  const i = SOURCE_ORDER.indexOf(f.replace(/\.json$/, ''));
  return i < 0 ? SOURCE_ORDER.length : i;
};
files.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));

for (const f of files) {
  const { source, cams: list, count, ...meta } = await readJson(resolve(RAW_DIR, f));
  sources[source] = meta;
  for (const c of list) add(c, source);
}

// Health hook: drop cameras the probe saw fail MAX_FAILS runs in a row.
const health = loadHealth();
const { kept, dropped: dead } = dropDead(cams, health);
cams = kept;

const { cams: enriched, stats } = enrichAll(cams, loadGeo());
cams = enriched;

for (const [name, meta] of Object.entries(sources)) meta.count = cams.filter((c) => c.source === name).length;

await mkdir(resolve(ROOT, 'public'), { recursive: true });
await writeFile(
  resolve(ROOT, 'public/cams.json'),
  JSON.stringify({ built: new Date().toISOString(), count: cams.length, sources, credits: CREDITS, cams }) + '\n',
);

const tally = (list, field) =>
  Object.entries(list.reduce((a, c) => ((a[c[field] ?? '—'] = (a[c[field] ?? '—'] || 0) + 1), a), {}))
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');
const fmt = (o) => Object.entries(o).map(([k, n]) => `${k} ${n}`).join(', ') || '—';

console.log(`public/cams.json: ${cams.length} cams`);
console.log(`  by source:   ${tally(cams, 'source')}`);
console.log(`  by kind:     ${tally(cams, 'kind')}`);
console.log(`  by category: ${tally(cams, 'category')}`);
console.log(`  duplicates dropped: ${JSON.stringify(dropped)}`);
console.log(`  page links converted to image or embed: ${converted}; link-outs with a preview picture: ${cams.filter((c) => c.kind === 'page' && c.thumbnail).length}`);
console.log(
  health
    ? `  dead dropped (fails >= ${MAX_FAILS}, health checked ${health.checked ?? 'never'}): ${dead.length}`
    : '  dead dropped: — (no data/health.json)',
);
console.log(`  without country: ${cams.filter((c) => !c.country).length}`);
console.log(`  without name:    ${cams.filter((c) => !c.name).length}`);
console.log(`  without place:   ${cams.filter((c) => !c.place).length}`);
console.log(`  country from: ${fmt(stats.country)}; differs from source: ${stats.countryChanged}`);
console.log(`  name filled from: ${fmt(stats.name)}`);
console.log(`  place filled from: ${fmt(stats.place)}`);
console.log('  category by source:');
for (const name of Object.keys(sources)) console.log(`    ${name}: ${tally(cams.filter((c) => c.source === name), 'category')}`);
