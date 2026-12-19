// Turn the upstream datasets into the small files in data/geo/ that
// tools/enrich.mjs reads. Run by hand when refreshing them; not part of the build.
//
//   node tools/geodata/prepare.mjs <ne_10m_admin_0_countries.geojson> <cities1000.txt>
//
// Inputs (download them into an empty directory of their own):
//   Natural Earth 1:10m Admin 0 – Countries, public domain
//     https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_admin_0_countries.geojson
//   GeoNames cities1000 (all places with population >= 1000), CC BY 4.0
//     https://download.geonames.org/export/dump/cities1000.zip
//
// Outputs:
//   data/geo/countries.json.gz  { source, licence, retrieved, countries: [{ cc, bbox, polys }] }
//     polys: polygons as arrays of rings, each ring a flat [lon, lat, lon, lat, ...]
//     list rounded to 3 decimals (about 100 m); rings under 0.05 degrees across keep 5.
//   data/geo/places.tsv.gz      "#" header lines, then name<TAB>lat<TAB>lon<TAB>cc
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { ROOT } from '../harvest/lib.mjs';

const [neFile, citiesFile] = process.argv.slice(2);
if (!neFile || !citiesFile) {
  console.error('usage: node tools/geodata/prepare.mjs <ne_10m_admin_0_countries.geojson> <cities1000.txt>');
  process.exit(1);
}
const OUT = resolve(ROOT, 'data/geo');
mkdirSync(OUT, { recursive: true });
const today = new Date().toISOString().slice(0, 10);

// Natural Earth leaves a few areas without an ISO code (-99). Map the ones
// where a camera could plausibly be; the rest fall back to the nearest country.
const NO_ISO = { SOL: 'SO', CYN: 'CY', CNM: 'CY', ESB: 'GB', WSB: 'GB', USG: 'CU', KAS: 'IN' };

const r3 = (n) => Math.round(n * 1000) / 1000;

// Douglas–Peucker: drop points closer than TOLERANCE degrees (about 300 m) to
// the simplified line. Coastlines carry most of the points; borders keep their shape.
const TOLERANCE = 0.003;
function simplify(pts) {
  if (pts.length < 5) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let maxD = 0;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      let t = len2 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
      t = Math.max(0, Math.min(1, t));
      const ex = px - (ax + t * dx);
      const ey = py - (ay + t * dy);
      const d = ex * ex + ey * ey;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (idx > 0 && maxD > TOLERANCE * TOLERANCE) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

const r5 = (n) => Math.round(n * 1e5) / 1e5;

function ring(coords) {
  // Tiny islands and enclaves (the Vatican is 0.001 degrees across in Natural
  // Earth) would vanish: keep them unsimplified at full precision.
  const xs = coords.map((p) => p[0]);
  const ys = coords.map((p) => p[1]);
  const tiny = Math.max(...xs) - Math.min(...xs) < 0.05 && Math.max(...ys) - Math.min(...ys) < 0.05;
  return tiny ? flatten(coords, r5) : flatten(simplify(coords), r3) || flatten(coords, r5);
}

function flatten(coords, round) {
  const flat = [];
  let px, py;
  for (const [x, y] of coords) {
    const rx = round(x);
    const ry = round(y);
    if (rx === px && ry === py) continue;
    flat.push(rx, ry);
    px = rx;
    py = ry;
  }
  return flat.length >= 8 ? flat : null; // at least 4 points (closed triangle)
}

const ne = JSON.parse(readFileSync(neFile, 'utf8'));
const byCc = new Map();
for (const f of ne.features) {
  const p = f.properties;
  let cc = p.ISO_A2_EH;
  if (!/^[A-Z]{2}$/.test(cc)) cc = NO_ISO[p.ADM0_A3];
  if (!cc) continue;
  const g = f.geometry;
  const polys = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const entry = byCc.get(cc) || { cc, bbox: [180, 90, -180, -90], polys: [] };
  for (const poly of polys) {
    const rings = poly.map(ring).filter(Boolean);
    if (!rings.length) continue;
    const outer = rings[0];
    for (let i = 0; i < outer.length; i += 2) {
      entry.bbox[0] = Math.min(entry.bbox[0], outer[i]);
      entry.bbox[1] = Math.min(entry.bbox[1], outer[i + 1]);
      entry.bbox[2] = Math.max(entry.bbox[2], outer[i]);
      entry.bbox[3] = Math.max(entry.bbox[3], outer[i + 1]);
    }
    entry.polys.push(rings);
  }
  if (entry.polys.length) byCc.set(cc, entry);
}
const countries = {
  source: 'Natural Earth 1:10m Admin 0 – Countries (ne_10m_admin_0_countries), https://www.naturalearthdata.com/',
  licence: 'Public domain',
  retrieved: today,
  countries: [...byCc.values()].sort((a, b) => a.cc.localeCompare(b.cc)),
};
writeFileSync(resolve(OUT, 'countries.json.gz'), gzipSync(JSON.stringify(countries), { level: 9 }));
console.log(`countries: ${countries.countries.length} -> data/geo/countries.json.gz`);

// GeoNames columns: 0 id, 1 name, 2 asciiname, 3 alternatenames, 4 lat, 5 lon,
// 6 feature class, 7 feature code, 8 country code, ... 14 population.
// Skip historical, abandoned and destroyed places, and city districts (PPLX): a
// camera in Innsbruck should get "Innsbruck", the name people search for, not "Pradl".
const SKIP_CODES = new Set(['PPLH', 'PPLQ', 'PPLW', 'PPLX']);
const rows = [];
for (const line of readFileSync(citiesFile, 'utf8').split('\n')) {
  const c = line.split('\t');
  if (c.length < 15 || SKIP_CODES.has(c[7])) continue;
  const name = c[1].replace(/[\t\n]/g, ' ').trim();
  if (!name) continue;
  rows.push(`${name}\t${r3(Number(c[4]))}\t${r3(Number(c[5]))}\t${c[8]}`);
}
const header = [
  '# Places with population >= 1000 from GeoNames cities1000 (https://www.geonames.org/),',
  '# licensed CC BY 4.0: "Contains data from GeoNames, geonames.org".',
  `# Retrieved ${today}. Columns: name, lat, lon, country code.`,
];
writeFileSync(resolve(OUT, 'places.tsv.gz'), gzipSync([...header, ...rows].join('\n') + '\n', { level: 9 }));
console.log(`places: ${rows.length} -> data/geo/places.tsv.gz`);
