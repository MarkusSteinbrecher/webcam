// Enrichment for the camera catalogue: country from coordinates, a name for
// unnamed cameras, a place, and a better category. Pure functions, used by
// tools/build-catalog.mjs; offline, no per-camera calls to any service.
//
// Datasets (prepared by tools/geodata/prepare.mjs, see the header there):
//   data/geo/countries.json.gz  Natural Earth 1:10m Admin 0 – Countries, public domain.
//   data/geo/places.tsv.gz      GeoNames cities1000, CC BY 4.0 (attribution needed:
//                               "Contains data from GeoNames, geonames.org").
//
// Run directly:
//   node tools/enrich.mjs              re-enrich public/cams.json in place and print stats
//   node tools/enrich.mjs <lat> <lon>  print country and nearest place for one point
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { ROOT } from './harvest/lib.mjs';

export const COUNTRIES_FILE = resolve(ROOT, 'data/geo/countries.json.gz');
export const PLACES_FILE = resolve(ROOT, 'data/geo/places.tsv.gz');

/** Credits for the datasets enrichment adds to the catalogue (GeoNames needs attribution). */
export const CREDITS = [
  {
    name: 'GeoNames',
    use: 'place names',
    licence: 'CC-BY-4.0',
    attribution: 'Contains data from GeoNames',
    attributionUrl: 'https://www.geonames.org/',
  },
  {
    name: 'Natural Earth',
    use: 'country borders',
    licence: 'Public domain',
    attribution: 'Made with Natural Earth',
    attributionUrl: 'https://www.naturalearthdata.com/',
  },
];

// ---------------------------------------------------------------------------
// Geometry

const R = 6371; // km
const RAD = Math.PI / 180;

/** Great-circle distance in km. */
export function distanceKm(lat1, lon1, lat2, lon2) {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/** Ray casting on a flat [lon, lat, lon, lat, ...] ring. */
export function inRing(ring, x, y) {
  let inside = false;
  const n = ring.length;
  for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
    const xi = ring[i];
    const yi = ring[i + 1];
    const xj = ring[j];
    const yj = ring[j + 1];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** A polygon is [outer, ...holes]. */
export const inPolygon = (rings, x, y) => inRing(rings[0], x, y) && !rings.slice(1).some((h) => inRing(h, x, y));

// Distance in km from a point to a ring's edges, on a local flat projection.
function ringDistanceKm(ring, lon, lat) {
  const kx = 111.32 * Math.cos(lat * RAD);
  const ky = 110.57;
  let best = Infinity;
  for (let i = 0; i < ring.length - 2; i += 2) {
    const ax = (ring[i] - lon) * kx;
    const ay = (ring[i + 1] - lat) * ky;
    const bx = (ring[i + 2] - lon) * kx;
    const by = (ring[i + 3] - lat) * ky;
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    const d = Math.hypot(ax + t * dx, ay + t * dy);
    if (d < best) best = d;
  }
  return best;
}

const bboxOf = (ring) => {
  const b = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < ring.length; i += 2) {
    if (ring[i] < b[0]) b[0] = ring[i];
    if (ring[i + 1] < b[1]) b[1] = ring[i + 1];
    if (ring[i] > b[2]) b[2] = ring[i];
    if (ring[i + 1] > b[3]) b[3] = ring[i + 1];
  }
  return b;
};

const inBox = (b, x, y, pad = 0) => x >= b[0] - pad && x <= b[2] + pad && y >= b[1] - pad && y <= b[3] + pad;

// ---------------------------------------------------------------------------
// Countries

/** Build a lookup index from `{ countries: [{ cc, polys }] }` (the shape of countries.json.gz). */
export function countryIndex(doc) {
  return doc.countries.map(({ cc, polys }) => {
    const parts = polys.map((rings) => ({ rings, bbox: bboxOf(rings[0]) }));
    return { cc, parts, bbox: bboxOf(parts.flatMap((p) => [p.bbox[0], p.bbox[1], p.bbox[2], p.bbox[3]])) };
  });
}

export function loadCountries(file = COUNTRIES_FILE) {
  return countryIndex(JSON.parse(gunzipSync(readFileSync(file)).toString('utf8')));
}

/**
 * Country at a point. Returns `{ cc, km }`: km is 0 inside a polygon, else the
 * distance to the nearest country within `maxKm` (coastal cameras just outside
 * the simplified outline). Returns null when nothing is that close.
 */
export function countryAt(index, lat, lon, maxKm = 50) {
  // Enclaves (the Vatican, San Marino) may lie inside a neighbour's outline
  // without a hole: when several polygons contain the point, the smallest wins.
  let hit = null;
  for (const c of index) {
    if (!inBox(c.bbox, lon, lat)) continue;
    for (const p of c.parts) {
      if (!inBox(p.bbox, lon, lat) || !inPolygon(p.rings, lon, lat)) continue;
      const area = (p.bbox[2] - p.bbox[0]) * (p.bbox[3] - p.bbox[1]);
      if (!hit || area < hit.area) hit = { cc: c.cc, area };
    }
  }
  if (hit) return { cc: hit.cc, km: 0 };
  // Degrees of padding that cover maxKm at this latitude.
  const padLat = maxKm / 110.57;
  const padLon = maxKm / (111.32 * Math.max(0.05, Math.cos(lat * RAD)));
  const pad = Math.max(padLat, padLon);
  let best = null;
  for (const c of index) {
    if (!inBox(c.bbox, lon, lat, pad)) continue;
    for (const p of c.parts) {
      if (!inBox(p.bbox, lon, lat, pad)) continue;
      const d = ringDistanceKm(p.rings[0], lon, lat);
      if (d <= maxKm && (!best || d < best.km)) best = { cc: c.cc, km: Math.round(d * 10) / 10 };
    }
  }
  return best;
}

/** Distance in km from a point to one country's outline (0 inside), or Infinity. */
export function distanceToCountry(index, cc, lat, lon) {
  const c = index.find((x) => x.cc === cc);
  if (!c) return Infinity;
  let best = Infinity;
  for (const p of c.parts) {
    if (inPolygon(p.rings, lon, lat)) return 0;
    best = Math.min(best, ringDistanceKm(p.rings[0], lon, lat));
  }
  return best;
}

// ---------------------------------------------------------------------------
// Places

const CELL = 0.5; // degrees
const cellKey = (lat, lon) => `${Math.floor(lat / CELL)},${Math.floor(lon / CELL)}`;

/** Build a grid index from `[{ name, lat, lon, cc }]`. */
export function placeIndex(places) {
  const grid = new Map();
  for (const p of places) {
    const k = cellKey(p.lat, p.lon);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k).push(p);
  }
  return grid;
}

export function loadPlaces(file = PLACES_FILE) {
  const places = [];
  for (const line of gunzipSync(readFileSync(file)).toString('utf8').split('\n')) {
    if (!line || line[0] === '#') continue;
    const [name, lat, lon, cc] = line.split('\t');
    places.push({ name, lat: Number(lat), lon: Number(lon), cc });
  }
  return placeIndex(places);
}

/** Nearest place within maxKm (at most 50): `{ name, cc, km }` or null. */
export function nearestPlace(grid, lat, lon, maxKm = 25) {
  const rLat = Math.ceil(maxKm / 110.57 / CELL);
  const rLon = Math.ceil(maxKm / (111.32 * Math.max(0.05, Math.cos(lat * RAD))) / CELL);
  const cy = Math.floor(lat / CELL);
  const cx = Math.floor(lon / CELL);
  let best = null;
  for (let y = cy - rLat; y <= cy + rLat; y++) {
    for (let x = cx - Math.min(rLon, 360 / CELL); x <= cx + Math.min(rLon, 360 / CELL); x++) {
      const wrapped = ((((x * CELL + 180) % 360) + 360) % 360) - 180; // across the antimeridian
      for (const p of grid.get(`${y},${Math.floor(wrapped / CELL)}`) || []) {
        const d = distanceKm(lat, lon, p.lat, p.lon);
        if (d <= maxKm && (!best || d < best.km)) best = { name: p.name, cc: p.cc, km: Math.round(d * 10) / 10 };
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Categories

/**
 * Rules over OSM tags, checked in order; the first match wins. `strong` rules
 * run first, `weak` ones last (see categorize()).
 */
const MAJOR_ROADS = /^(motorway|trunk|primary|secondary|tertiary)(_link)?$|^(motorway_junction|traffic_signals|services|rest_area|toll_gantry)$/;
export const TAG_RULES = {
  strong: [
    ['airport', (t) => t.aeroway],
    ['wildlife', (t) => /^(zoo|aquarium)$/.test(t.tourism) || t.zoo],
    ['harbour', (t) => t.harbour || t['seamark:type'] || t.leisure === 'marina' || t.amenity === 'ferry_terminal'],
    ['harbour', (t) => /^(lighthouse|pier|breakwater)$/.test(t.man_made) || /^(harbour|port)$/.test(t.landuse)],
    ['beach', (t) => t.natural === 'beach' || /^(beach_resort|bathing_place)$/.test(t.leisure)],
    ['mountain', (t) => t.aerialway || t['piste:type'] || /^(skiing|ski_jumping)$/.test(t.sport) || t.landuse === 'winter_sports'],
    ['mountain', (t) => /^(alpine_hut|wilderness_hut)$/.test(t.tourism) || t.mountain_pass === 'yes'],
    ['mountain', (t) => /^(peak|glacier|saddle|volcano|ridge|arete)$/.test(t.natural)],
    ['traffic', (t) => MAJOR_ROADS.test(t.highway) || t.surveillance === 'traffic' || t['surveillance:type'] === 'ALPR'],
    ['weather', (t) => t.man_made === 'monitoring_station'],
  ],
  weak: [
    ['city', (t) => /^(city|town|suburb|quarter|neighbourhood|square|borough)$/.test(t.place)],
    ['city', (t) => /^(townhall|marketplace)$/.test(t.amenity) || t.highway === 'pedestrian'],
    ['city', (t) => /^(cathedral|church)$/.test(t.building) && !t.natural],
    ['mountain', (t) => Number.parseFloat(t.ele) >= 1500],
  ],
};

/**
 * Known camera hosts, matched as a substring of the URL's host name. `strong`
 * rules run right after the strong tag rules: road authorities publish traffic
 * cameras whatever the camera is called ("Plaza de España"). `weak` rules run
 * after the keywords on the record's own text: a weather network's camera
 * named "Triglav Lodge" is still a mountain camera.
 */
export const HOST_RULES = {
  strong: [
    ['traffic', ['511', 'traffic', 'trafic', 'trafik', 'verkehr', 'informo.madrid.es', 'dgt.es', 'ristmikud.tallinn.ee',
      'travelwise', 'wsdot', 'dot.ca.gov', 'dot.ny.gov', 'dot.state.', 'dot.wi.gov', 'ctroads', 'chart.maryland.gov',
      'asfinag', 'vegvesen', 'mto.gov.on.ca', 'tripcheck', 'cotrip', 'utinform', 'kozut', 'achdidaho', 'inforoute',
      'drivebc', 'kandrive', 'vejdirektoratet', 'autostrade']],
    // USGS river cameras are named after the nearest highway; keep them scenic.
    ['scenic', ['apps.usgs.gov']],
  ],
  weak: [
    ['weather', ['pioupiou', 'balisemeteo', 'idokep', 'meteo', 'wetter', 'weather']],
    ['mountain', ['bergfex', 'skiline', 'skiresort']],
  ],
};

/** First host rule in `rules` that matches the URL's host: a category or undefined. */
export function hostCategory(rules, url) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return undefined;
  }
  return rules.find(([, parts]) => parts.some((p) => host.includes(p)))?.[0];
}

/**
 * Keyword rules, checked in order, first over the record's own text (name,
 * place, short OSM texts, source hints), later over the URL. Text is lower-cased with accents
 * removed ("Hütte" -> "hutte", "Météo" -> "meteo"). Each entry is a regular
 * expression fragment matched as a whole word; \w stands for any letter or
 * digit, so use \w* for compounds.
 */
export const KEYWORD_RULES = [
  // Traffic first: road cameras are often named after the nearest beach, port or square.
  ['traffic', ['(?<!commercial )traffic\\w*', 'verkehr\\w*', 'verkeer\\w*', 'trafi[ck]o?', 'trafik\\w*', 'liikenne\\w*',
    'movilidad', 'autobahn\\w*', 'motorway', 'freeway', 'interstate', 'i \\d{1,3}', 'us \\d{1,3}', 'sr \\d{1,3}', 'hwy',
    'highway', 'autoroute', 'autostrada', 'autopista', 'road(?! bridge)', 'roads', 'tunnel', 'kreuzung', 'peage',
    'toll ?(?:plaza|gate|booth)', '(?:department|dept) of transportation', 'transportation']],
  ['airport', ['airport', 'airfield', 'aerodrome', 'heliport', '\\w*flughafen', 'flugplatz', 'aeroport', 'aeropuerto',
    'aeroporto', 'aerodromo', 'lotnisko', 'luchthaven', 'lufthavn', 'flygplats', 'lentoasema']],
  ['wildlife', ['zoo', 'tierpark', 'wildpark', 'aquarium', 'wildlife', 'safari', '\\w*nest', 'nestcam', 'birdcam',
    'bird ?feeder', 'vogelhaus', 'futterhaus', 'storch\\w*', 'stork', 'osprey', 'penguins?', 'pinguin\\w*',
    'puffins?', 'falcons?', 'wanderfalke\\w*', 'owl ?cam', 'nistkasten']],
  ['harbour', ['harbou?r', '\\w*hafen', 'marina', 'port', 'ports', 'seaport', 'ferry', 'faehre', 'fahre', 'pier',
    'quay', 'quai', 'lighthouse', 'leuchtturm', 'phare', 'faro', 'hamn', 'havn', '\\w*bathavn', 'gjestehavn', 'haven',
    'porto turistico', 'puerto deportivo', 'jachthaven', 'schleuse']],
  ['beach', ['beach\\w*', 'strand', 'strande', '\\w+strand', 'strand(?:bad|korb|promenade|haus)', 'plage', 'playa',
    'praia', 'spiaggia', 'surf(?:ing|cam|spot|er|ers|break|report)?', 'lido', 'seebad', 'badestelle', 'bathing']],
  ['mountain', ['ski\\w*', 'piste\\w*', 'berg', 'berge', 'berg(?:station|bahn\\w*|hotel|haus|gasthof|restaurant|see)',
    'talstation', 'seilbahn\\w*', 'gondel\\w*', 'gondola', 'sessellift', 'chair ?lift', '(?<!boat )lift(?! bridge)',
    '\\w+lift',
    'alm', 'almen', 'alpe', 'alpen\\w*', 'alpine?', '\\w*hutte', '\\w*huette', 'refuge', 'rifugio', 'refugio',
    'gipfel\\w*', 'summit', 'peak', 'mountains?', 'montagne', 'monte', 'mont', 'glacier', 'gletscher', 'snow\\w*',
    'schnee\\w*', 'joch', 'pass', 'passo', 'col', 'volcano', 'vulkan', 'funicular']],
  ['weather', ['weather\\w*', 'wetter\\w*', 'meteo\\w*', 'tiempo', 'allsky', 'sky ?cam', 'wolkencam']],
  ['city', ['city', 'downtown', 'skyline', 'old ?town', '\\w*stadt', 'ville', 'citta', 'ciudad', 'cidade', 'stad',
    'centrum', 'centro', 'zentrum', 'innenstadt', '\\w*platz', 'square', 'plaza', 'piazza', 'place', 'plein',
    'rynek', 'namesti', 'torget', 'torg', 'markt\\w*', 'market', 'rathaus', 'town ?hall', 'cathedral', 'kathedrale',
    'dom', 'promenade', 'boulevard', 'street', 'strasse']],
];

// Word boundaries that know about letters outside ASCII (ø, æ, ł survive folding).
const L = '[\\p{L}\\p{N}]';
const COMPILED = KEYWORD_RULES.map(([category, words]) => [
  category,
  new RegExp(`(?<!${L})(?:${words.join('|').replaceAll('\\w', L)})(?!${L})`, 'u'),
]);

/** Lower case, accents removed, URL punctuation turned into spaces. */
export function fold(s) {
  return String(s)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .replace(/https?:\/\//g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ');
}

// Host and path only: query strings carry map-layer switches ("show=weatherWarnings").
// webcams.travel puts "Weather" into every slug ("/webcam/1208635728-Weather-Mont-…").
const urlWords = (url) =>
  url &&
  String(url)
    .replace(/[?#].*$/, '')
    .replace(/\/\d+-weather-/i, '/');

const join = (parts) => fold(parts.filter(Boolean).join(' | '));

/** What the record says about itself: name, place, short OSM texts, source hints. */
export function recordText(c) {
  const t = c.tags || {};
  // Long free-text descriptions (NPS) mention roads and weather in passing: left out.
  return join([c.name, c.place, t.description, t['name:en'], t.official_name, t.alt_name, t.operator, ...(c.hints || [])]);
}

/** Host and path of the camera URL and homepage. */
export const urlText = (c) => join([urlWords(c.url), urlWords(c.homepage)]);

/** First keyword rule that matches the text: `[category, matchedWord]` or null. */
export function keywordCategory(text) {
  for (const [category, re] of COMPILED) {
    const m = re.exec(text);
    if (m) return [category, m[0]];
  }
  return null;
}

const tagCategory = (rules, t) => rules.find(([, test]) => test(t))?.[0];

/**
 * Category for one camera. A specific category set by the harvester (anything
 * but the `scenic` fallback) is kept. Otherwise the first of, in order:
 * strong OSM tag rules, strong host rules, keywords in the record's own text,
 * weak host rules, keywords in the URL, weak tag rules; else `scenic`.
 */
export function categorize(c) {
  if (c.category && c.category !== 'scenic') return c.category;
  const t = c.tags || {};
  return (
    tagCategory(TAG_RULES.strong, t) ||
    hostCategory(HOST_RULES.strong, c.url) ||
    keywordCategory(recordText(c))?.[0] ||
    hostCategory(HOST_RULES.weak, c.url) ||
    keywordCategory(urlText(c))?.[0] ||
    tagCategory(TAG_RULES.weak, t) ||
    'scenic'
  );
}

// ---------------------------------------------------------------------------
// Names and places

/** Host name of a URL without "www.", or null (also for bare IP addresses, which are no name). */
export function hostName(url) {
  let host;
  try {
    host = new URL(url).hostname.replace(/^www\d*\./i, '');
  } catch {
    return null;
  }
  if (!host || /^[\d.]+$/.test(host) || host.startsWith('[')) return null;
  return host;
}

/** A place name from OSM address-like tags, or null. */
export function tagPlace(t = {}) {
  const v =
    t['addr:place'] || t['addr:hamlet'] || t['addr:village'] || t['addr:suburb'] || t['addr:town'] || t['addr:city'];
  if (v) return v.trim();
  if (t.is_in) return t.is_in.split(/[;,]/)[0].trim() || null;
  return null;
}

const SHORT = 60; // longest description used as a name
const NEAR_KM = 3; // closer than this a camera takes the place's name; farther it is "Near <place>"

/**
 * Best name for an unnamed camera, from what the record itself says, then a
 * nearby place, then the URL's host. Never made up. `near` is the result of
 * nearestPlace() or null. Returns `{ name, from }`; name is null when nothing fits.
 */
export function nameFor(c, near) {
  if (c.name) return { name: c.name, from: 'source' };
  const t = c.tags || {};
  const alt = t['name:en'] || t.official_name || t.alt_name || t.short_name || t.loc_name;
  if (alt) return { name: alt, from: 'tags' };
  const desc = (t.description || c.description || '').trim();
  if (desc && desc.length <= SHORT && !/^https?:/i.test(desc)) return { name: desc, from: 'description' };
  const place = tagPlace(t) || c.place;
  if (place) return { name: place, from: 'place' };
  if (t.operator) return { name: t.operator, from: 'operator' };
  if (near) return { name: near.km <= NEAR_KM ? near.name : `Near ${near.name}`, from: 'geonames' };
  const host = hostName(c.url);
  return { name: host, from: host ? 'host' : null };
}

// ---------------------------------------------------------------------------
// Putting it together

/** Fields only enrichment reads; the build never publishes them. */
export const INTERNAL_FIELDS = ['tags', 'hints'];

// Distances used when filling place and name from GeoNames.
export const PLACE_KM = 10; // fill `place` with a town this close
export const NAME_KM = 25; // "Near X" as a last resort before the host name
export const BORDER_KM = 3; // Natural Earth 1:10m borders can be 2-3 km off: trust the source this close

/**
 * Enrich one camera record. `geo` is `{ countries, places }` from
 * loadCountries() / loadPlaces() (either may be missing). Returns a new
 * record without internal or empty fields, and `how` describing what was done.
 */
export function enrichCam(c, geo = {}) {
  const how = {};
  const out = { ...c };

  // Country: a polygon hit wins (it is where the camera is), except within
  // BORDER_KM of the country the source names, where the simplified borders
  // are less exact than the source; then what the source said; then the
  // nearest country for points just off the coast.
  if (geo.countries) {
    const hit = countryAt(geo.countries, c.lat, c.lon);
    const src = c.country?.toUpperCase();
    if (hit?.km === 0 && src && src !== hit.cc && distanceToCountry(geo.countries, src, c.lat, c.lon) <= BORDER_KM) {
      how.country = 'source';
    } else if (hit?.km === 0) {
      if (src && src !== hit.cc) how.countryChanged = `${src}->${hit.cc}`;
      out.country = hit.cc;
      how.country = 'polygon';
    } else if (src) {
      how.country = 'source';
    } else if (hit) {
      out.country = hit.cc;
      how.country = 'nearest';
    }
  } else if (c.country) how.country = 'source';
  if (out.country) out.country = out.country.toUpperCase();

  const near = geo.places && (!c.name || !c.place) ? nearestPlace(geo.places, c.lat, c.lon, NAME_KM) : null;

  if (!c.place) {
    const p = tagPlace(c.tags);
    if (p) {
      out.place = p;
      how.place = 'tags';
    } else if (near && near.km <= PLACE_KM) {
      out.place = near.name;
      how.place = 'geonames';
    }
  }

  if (!c.name) {
    const { name, from } = nameFor(c, near);
    out.name = name;
    if (from) how.name = from;
  }

  out.category = categorize(c);
  if (out.category !== (c.category || 'scenic')) how.category = true;

  for (const k of INTERNAL_FIELDS) delete out[k];
  for (const [k, v] of Object.entries(out)) if (v === null || v === undefined || v === '') delete out[k];
  return { cam: out, how };
}

/** Enrich a list; returns `{ cams, stats }`. */
export function enrichAll(cams, geo = {}) {
  const stats = { country: {}, place: {}, name: {}, countryChanged: 0 };
  const out = cams.map((c) => {
    const { cam, how } = enrichCam(c, geo);
    const inc = (field) => how[field] && (stats[field][how[field]] = (stats[field][how[field]] || 0) + 1);
    inc('country');
    inc('place');
    inc('name');
    if (how.countryChanged) stats.countryChanged++;
    return cam;
  });
  return { cams: out, stats };
}

/** Load both datasets, or whichever exists. */
export function loadGeo() {
  const geo = {};
  try {
    geo.countries = loadCountries();
  } catch (e) {
    console.warn(`enrich: no country data (${e.message})`);
  }
  try {
    geo.places = loadPlaces();
  } catch (e) {
    console.warn(`enrich: no place data (${e.message})`);
  }
  return geo;
}

// ---------------------------------------------------------------------------
// CLI

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const geo = loadGeo();
  const [lat, lon] = process.argv.slice(2).map(Number);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    console.log({ country: countryAt(geo.countries, lat, lon), place: nearestPlace(geo.places, lat, lon, 50) });
  } else {
    const file = resolve(ROOT, 'public/cams.json');
    const doc = JSON.parse(readFileSync(file, 'utf8'));
    const { cams, stats } = enrichAll(doc.cams, geo);
    writeFileSync(file, JSON.stringify({ ...doc, cams, credits: CREDITS }) + '\n');
    console.log(`public/cams.json: ${cams.length} cams re-enriched`, stats);
  }
}
