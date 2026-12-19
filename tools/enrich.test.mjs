// node --test tools/*.test.mjs
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  categorize,
  countryAt,
  countryIndex,
  distanceKm,
  enrichAll,
  enrichCam,
  fold,
  hostName,
  inPolygon,
  keywordCategory,
  loadGeo,
  nameFor,
  nearestPlace,
  placeIndex,
} from './enrich.mjs';

// Two unit squares side by side, A with a hole, plus an island of B.
const square = (x, y, s = 1) => [x, y, x + s, y, x + s, y + s, x, y + s, x, y];
const TOY = countryIndex({
  countries: [
    { cc: 'AA', polys: [[square(0, 0, 10), square(4, 4, 2)]] },
    { cc: 'BB', polys: [[square(10, 0, 10)], [square(30, 0, 1)]] },
  ],
});

describe('geometry', () => {
  it('distanceKm: one degree of latitude is about 111 km', () => {
    assert.ok(Math.abs(distanceKm(0, 0, 1, 0) - 111.2) < 0.5);
  });
  it('inPolygon respects holes', () => {
    assert.equal(inPolygon([square(0, 0, 10), square(4, 4, 2)], 1, 1), true);
    assert.equal(inPolygon([square(0, 0, 10), square(4, 4, 2)], 5, 5), false);
  });
});

describe('countryAt', () => {
  it('finds the polygon a point is in', () => {
    assert.deepEqual(countryAt(TOY, 1, 1), { cc: 'AA', km: 0 });
    assert.deepEqual(countryAt(TOY, 5, 15), { cc: 'BB', km: 0 });
    assert.deepEqual(countryAt(TOY, 0.5, 30.5), { cc: 'BB', km: 0 });
  });
  it('falls back to the nearest country within maxKm', () => {
    const r = countryAt(TOY, 0.5, 31.1); // about 11 km east of the island
    assert.equal(r.cc, 'BB');
    assert.ok(r.km > 10 && r.km < 12);
  });
  it('returns null far from everything', () => {
    assert.equal(countryAt(TOY, 0.5, 40), null);
  });
  it('a point in a hole is not in that country', () => {
    // The hole is 2 x 2 degrees; its centre is > 100 km from any edge.
    assert.equal(countryAt(TOY, 5, 5, 50), null);
  });
});

describe('nearestPlace', () => {
  const grid = placeIndex([
    { name: 'Near', lat: 47.0, lon: 11.0, cc: 'AT' },
    { name: 'Far', lat: 47.3, lon: 11.0, cc: 'AT' },
    { name: 'East', lat: 0, lon: 179.95, cc: 'FJ' },
  ]);
  it('picks the closest place', () => {
    assert.equal(nearestPlace(grid, 47.05, 11.0).name, 'Near');
  });
  it('respects maxKm', () => {
    assert.equal(nearestPlace(grid, 47.0, 12.0, 25), null);
  });
  it('looks across the antimeridian', () => {
    assert.equal(nearestPlace(grid, 0, -179.95, 25)?.name, 'East');
  });
});

describe('keyword rules', () => {
  const cat = (s) => keywordCategory(fold(s))?.[0];
  it('folds accents and punctuation', () => {
    assert.equal(fold('Hütte – Météo/Straße'), 'hutte meteo strasse');
  });
  const cases = [
    ['Skigebiet Hochzeiger', 'mountain'],
    ['Bergstation Sonnenkopf', 'mountain'],
    ['Seiser Alm - Compatsch', 'mountain'],
    ['Berghütte Schareben', 'mountain'],
    ['Strandbad Wedel', 'beach'],
    ['Quiberon - La Grande Plage', 'beach'],
    ['Playa del Inglés', 'beach'],
    ['Yachthafen Lindau', 'harbour'],
    ['Port de Morges', 'harbour'],
    ['Marina Punat', 'harbour'],
    ['Flughafen Zürich Dock B', 'airport'],
    ['Storchennest Nienburg', 'wildlife'],
    ['Tierpark Görlitz', 'wildlife'],
    ['Wetterstation Monschau', 'weather'],
    ['Station météo du Salève', 'weather'],
    ['A8 Autobahn bei Rosenheim', 'traffic'],
    ['I-93 at Sullivan Square (Exit 28)', 'traffic'],
    ['Marktplatz Bretten', 'city'],
    ['Skyline Frankfurt', 'city'],
    ['Terna småbåthavn', 'harbour'],
    ['Kesslerlift - Die Plattform', 'mountain'],
    ['Place Stanislas', 'city'],
  ];
  for (const [text, want] of cases) it(`${text} -> ${want}`, () => assert.equal(cat(text), want));

  it('does not misfire on look-alike words', () => {
    assert.equal(cat('Heidelberg Hauptstraße 5'.replace('straße', '')), undefined); // -berg town
    assert.equal(cat('Kowalski Gdański'), undefined); // Polish -ski adjectives
    assert.equal(cat('Palma de Mallorca'), undefined); // "alm" inside a word
    assert.equal(cat('Surface water'), undefined); // not "surf"
    assert.equal(cat('Commercial traffic aerodrome'), 'airport');
    assert.equal(cat('Niederfinow Boat Lift'), undefined);
    assert.equal(cat('Chapman Mills & Strandherd'), undefined);
    assert.equal(cat('København Rådhuspladsen'), undefined); // "havn" after a non-ASCII letter
    assert.equal(cat('Łódź Główna'), undefined);
  });
});

describe('categorize', () => {
  it('keeps a specific category from the source', () => {
    assert.equal(categorize({ category: 'traffic', name: 'Beach Road' }), 'traffic');
  });
  it('uses strong OSM tags before keywords', () => {
    assert.equal(categorize({ name: 'Hotel Strand', tags: { aerialway: 'gondola' } }), 'mountain');
    assert.equal(categorize({ name: 'x', tags: { natural: 'beach' } }), 'beach');
    assert.equal(categorize({ name: 'x', tags: { aeroway: 'aerodrome' } }), 'airport');
    assert.equal(categorize({ name: 'x', tags: { leisure: 'marina' } }), 'harbour');
    assert.equal(categorize({ name: 'x', tags: { tourism: 'zoo' } }), 'wildlife');
    assert.equal(categorize({ name: 'x', tags: { highway: 'motorway_junction' } }), 'traffic');
  });
  it('a road authority host wins over the name', () => {
    assert.equal(categorize({ name: 'Plaza de España', url: 'https://informo.madrid.es/cameras/1.jpg' }), 'traffic');
  });
  it('the name wins over a weather network host', () => {
    assert.equal(categorize({ name: 'Triglav Lodge', hints: ['mountain hut'], url: 'https://meteo.arso.gov.si/k/' }), 'mountain');
    assert.equal(categorize({ name: 'Kamen', url: 'https://www.meteoblue.com/de/wetter/webcams/kamen' }), 'weather');
  });
  it('uses the URL when the name says nothing', () => {
    assert.equal(categorize({ name: 'Cam 2', url: 'https://example.org/strand/cam2.jpg' }), 'beach');
  });
  it('ignores query strings and long descriptions', () => {
    assert.equal(categorize({ name: 'x', url: 'https://example.org/map?show=weatherWarnings' }), 'scenic');
    assert.equal(categorize({ name: 'Crater Lake', description: 'View from the rim road on a clear day' }), 'scenic');
  });
  it('uses Wikidata class labels in hints', () => {
    assert.equal(categorize({ name: 'Verbier', hints: ['ski resort', 'village'] }), 'mountain');
  });
  it('weak tags come last, scenic is the fallback', () => {
    assert.equal(categorize({ name: 'Cam', tags: { place: 'town' } }), 'city');
    assert.equal(categorize({ name: 'Cam', tags: { ele: '2100' } }), 'mountain');
    assert.equal(categorize({ name: 'Lake view', url: 'https://example.org/cam.jpg' }), 'scenic');
  });
});

describe('names', () => {
  it('hostName strips www and refuses IP addresses', () => {
    assert.equal(hostName('https://www.foto-webcam.eu/webcam/x/'), 'foto-webcam.eu');
    assert.equal(hostName('http://64.222.170.118/#view'), null);
    assert.equal(hostName('not a url'), null);
  });
  it('prefers what the record says, then a near place, then the host', () => {
    const url = 'https://cams.example.org/a.jpg';
    assert.deepEqual(nameFor({ name: 'Given', url }), { name: 'Given', from: 'source' });
    assert.equal(nameFor({ url, tags: { 'name:en': 'English' } }).name, 'English');
    assert.equal(nameFor({ url, tags: { description: 'Blick auf den See' } }).name, 'Blick auf den See');
    assert.equal(nameFor({ url, tags: { 'addr:village': 'Gerlos', operator: 'Op' } }).name, 'Gerlos');
    assert.equal(nameFor({ url, tags: { operator: 'Bergbahnen X' } }).name, 'Bergbahnen X');
    assert.equal(nameFor({ url }, { name: 'Zell', km: 1.2 }).name, 'Zell');
    assert.equal(nameFor({ url }, { name: 'Zell', km: 12 }).name, 'Near Zell');
    assert.deepEqual(nameFor({ url }, null), { name: 'cams.example.org', from: 'host' });
    assert.deepEqual(nameFor({ url: 'http://10.0.0.1/x' }, null), { name: null, from: null });
  });
  it('ignores long descriptions as names', () => {
    const desc = 'x'.repeat(80);
    assert.equal(nameFor({ url: 'https://a.example/', tags: { description: desc } }).name, 'a.example');
  });
});

describe('enrichCam', () => {
  const geo = {
    countries: TOY,
    places: placeIndex([{ name: 'Toyville', lat: 1, lon: 1.02, cc: 'AA' }]),
  };
  it('fills country, place, name and category and drops internal and empty fields', () => {
    const { cam, how } = enrichCam(
      { id: 'x', name: null, lat: 1, lon: 1, url: 'https://e.org/skilift.jpg', tags: { a: 1 }, hints: ['h'], place: '' },
      geo,
    );
    assert.deepEqual(cam, {
      id: 'x', name: 'Toyville', lat: 1, lon: 1, url: 'https://e.org/skilift.jpg',
      country: 'AA', place: 'Toyville', category: 'mountain',
    });
    assert.deepEqual(how, { country: 'polygon', place: 'geonames', name: 'geonames', category: true });
  });
  it('a polygon hit overrides the source country, except close to the source country border', () => {
    // lon 10.01 is in BB, about 1 km from AA's border.
    assert.equal(enrichCam({ id: 'a', lat: 5, lon: 10.01, url: 'u', country: 'AA' }, geo).cam.country, 'AA');
    assert.equal(enrichCam({ id: 'b', lat: 5, lon: 10.01, url: 'u', country: 'aa' }, geo).cam.country, 'AA');
    assert.equal(enrichCam({ id: 'c', lat: 5, lon: 18, url: 'u', country: 'AA' }, geo).cam.country, 'BB');
  });
  it('keeps the source country when there is no polygon hit', () => {
    assert.equal(enrichCam({ id: 'd', lat: 50, lon: 50, url: 'u', country: 'zz' }, geo).cam.country, 'ZZ');
  });
  it('enrichAll counts what it did', () => {
    const { cams, stats } = enrichAll([{ id: 'e', lat: 1, lon: 1, url: 'https://e.org/', name: 'N' }], geo);
    assert.equal(cams.length, 1);
    assert.deepEqual(stats.country, { polygon: 1 });
  });
});

describe('vendored datasets (data/geo)', () => {
  const geo = loadGeo();
  const cases = [
    ['Vienna', 48.2082, 16.3738, 'AT'],
    ['Zermatt', 46.0207, 7.7491, 'CH'],
    ['Monaco', 43.7384, 7.4246, 'MC'],
    ['Vatican (inside Natural Earth\'s small outline)', 41.9033, 12.4533, 'VA'],
    ['Vaduz', 47.141, 9.5209, 'LI'],
    ['Helgoland (island)', 54.1823, 7.8853, 'DE'],
    ['Mariehamn (Åland)', 60.0973, 19.9348, 'AX'],
    ['Pristina', 42.6629, 21.1655, 'XK'],
    ['Honolulu', 21.3069, -157.8583, 'US'],
    ['Fiji, east of 180°', -16.7, -179.9, 'FJ'],
  ];
  for (const [label, lat, lon, cc] of cases) {
    it(`${label} -> ${cc}`, () => assert.equal(countryAt(geo.countries, lat, lon)?.cc, cc));
  }
  it('open ocean has no country', () => {
    assert.equal(countryAt(geo.countries, 30, -40), null);
  });
  it('a GeoNames place is found near Innsbruck', () => {
    const p = nearestPlace(geo.places, 47.2692, 11.4041, 5);
    assert.equal(p?.cc, 'AT');
  });
});
