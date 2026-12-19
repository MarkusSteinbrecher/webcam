// OpenStreetMap: every object tagged contact:webcam=*. ODbL.
//
// Category, fallback name and country are worked out later by tools/enrich.mjs
// from the tags kept here (`tags` stays in data/raw and is dropped by the build).
import { cam, fetchJson, writeRaw } from './lib.mjs';

const ENDPOINT = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
const QUERY = '[out:json][timeout:180];nwr["contact:webcam"];out center tags;';

// Tags enrichment looks at. Everything else is dropped to keep data/raw small.
const KEEP_TAGS = [
  'name:en', 'official_name', 'alt_name', 'short_name', 'loc_name', 'description', 'operator',
  'addr:city', 'addr:town', 'addr:village', 'addr:place', 'addr:hamlet', 'addr:suburb', 'addr:country', 'is_in',
  'tourism', 'natural', 'leisure', 'aerialway', 'piste:type', 'sport', 'landuse', 'man_made',
  'surveillance', 'surveillance:type', 'camera:type', 'harbour', 'seamark:type', 'aeroway', 'place',
  'highway', 'railway', 'amenity', 'building', 'historic', 'waterway', 'water', 'mountain_pass',
  'zoo', 'attraction', 'ele',
];

// The public Overpass instances are often overloaded; try the mirrors in turn.
const ENDPOINTS = [
  ENDPOINT,
  'https://overpass.private.coffee/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
let data;
for (const endpoint of ENDPOINTS) {
  try {
    data = await fetchJson(endpoint, {
      method: 'POST',
      body: new URLSearchParams({ data: QUERY }),
      timeoutMs: 240_000,
    });
    break;
  } catch (e) {
    console.warn(`osm: ${e.message}`);
  }
}
if (!data) throw new Error('osm: every Overpass endpoint failed');

const cams = [];
for (const el of data.elements) {
  const t = el.tags || {};
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  const tags = {};
  for (const k of KEEP_TAGS) if (t[k]) tags[k] = t[k];
  const urls = t['contact:webcam'].split(';').map((s) => s.trim()).filter(Boolean);
  urls.forEach((url, i) => {
    cams.push(
      cam({
        id: `osm-${el.type[0]}${el.id}${i ? `-${i + 1}` : ''}`,
        name: t.name,
        lat,
        lon,
        url,
        homepage: t.website || t['contact:website'],
        osm: `${el.type}/${el.id}`,
        tags: Object.keys(tags).length ? tags : undefined,
      }),
    );
  });
}

await writeRaw(
  'osm',
  {
    licence: 'ODbL-1.0',
    attribution: '© OpenStreetMap contributors',
    attributionUrl: 'https://www.openstreetmap.org/copyright',
  },
  cams,
);
