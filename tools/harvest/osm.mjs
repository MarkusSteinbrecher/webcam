// OpenStreetMap: every object tagged contact:webcam=*. ODbL.
import { cam, fetchJson, writeRaw } from './lib.mjs';

const ENDPOINT = process.env.OVERPASS_URL || 'https://overpass-api.de/api/interpreter';
const QUERY = '[out:json][timeout:180];nwr["contact:webcam"];out center tags;';

function category(t) {
  if (t.aerialway || t['piste:type'] || t.sport === 'skiing' || t.landuse === 'winter_sports') return 'mountain';
  if (t.tourism === 'alpine_hut' || t.tourism === 'wilderness_hut' || t.natural === 'peak') return 'mountain';
  if (t.leisure === 'marina' || t.harbour || t.seamark_type || t['seamark:type']) return 'harbour';
  if (t.natural === 'beach' || t.leisure === 'beach_resort') return 'beach';
  if (t.aeroway) return 'airport';
  if (t.highway || t.man_made === 'surveillance' && t['surveillance:type'] === 'traffic') return 'traffic';
  if (t.place || t.amenity === 'townhall') return 'city';
  return 'scenic';
}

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
  const urls = t['contact:webcam'].split(';').map((s) => s.trim()).filter(Boolean);
  urls.forEach((url, i) => {
    cams.push(
      cam({
        id: `osm-${el.type[0]}${el.id}${i ? `-${i + 1}` : ''}`,
        name: t.name || t.operator || t['addr:city'],
        lat,
        lon,
        url,
        country: t['addr:country']?.toUpperCase(),
        place: t['addr:city'],
        category: category(t),
        homepage: t.website || t['contact:website'],
        osm: `${el.type}/${el.id}`,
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
