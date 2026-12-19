// Merge data/curated.json and data/raw/*.json into public/cams.json.
// Curated cams win; after that sources win in SOURCE_ORDER. Two records are
// the same camera when they share a URL (ignoring scheme, "www." and a
// trailing slash).
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { RAW_DIR, ROOT } from './harvest/lib.mjs';

const SOURCE_ORDER = ['nps', 'digitraffic', 'osm', 'wikidata', 'opentrafficcam'];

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
const cams = [];
const byUrl = new Map();
const ids = new Set();
const dropped = {};

function add(c, source) {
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

for (const [name, meta] of Object.entries(sources)) meta.count = cams.filter((c) => c.source === name).length;

await mkdir(resolve(ROOT, 'public'), { recursive: true });
await writeFile(
  resolve(ROOT, 'public/cams.json'),
  JSON.stringify({ built: new Date().toISOString(), count: cams.length, sources, cams }) + '\n',
);

const tally = (field) =>
  Object.entries(cams.reduce((a, c) => ((a[c[field] ?? '—'] = (a[c[field] ?? '—'] || 0) + 1), a), {}))
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${k} ${n}`)
    .join(', ');

console.log(`public/cams.json: ${cams.length} cams`);
console.log(`  by source:   ${tally('source')}`);
console.log(`  by kind:     ${tally('kind')}`);
console.log(`  by category: ${tally('category')}`);
console.log(`  duplicates dropped: ${JSON.stringify(dropped)}`);
