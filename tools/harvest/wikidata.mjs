// Wikidata: items with P4238 "webcam page URL" and a coordinate. CC0.
//
// The English labels of the item's "instance of" (P31) classes go into
// `hints` so tools/enrich.mjs can pick a category ("ski resort" -> mountain).
// `hints` stays in data/raw; the build drops it.
import { cam, fetchJson, writeRaw } from './lib.mjs';

const QUERY = `
SELECT ?item ?itemLabel ?url ?coord ?iso ?typeLabel WHERE {
  ?item wdt:P4238 ?url ; wdt:P625 ?coord .
  OPTIONAL { ?item wdt:P17 ?c . ?c wdt:P297 ?iso }
  OPTIONAL { ?item wdt:P31 ?type . ?type rdfs:label ?typeLabel FILTER(LANG(?typeLabel) = "en") }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,de,fr,es,it,mul" }
}`;

const data = await fetchJson(
  'https://query.wikidata.org/sparql?' + new URLSearchParams({ format: 'json', query: QUERY }),
  { headers: { Accept: 'application/sparql-results+json' } },
);

// One row per item × URL × coordinate × country × class: fold them per item and URL.
// The first coordinate and country win.
const byKey = new Map();
const perItem = new Map();
for (const b of data.results.bindings) {
  const qid = b.item.value.split('/').pop();
  const url = b.url.value;
  const key = `${qid} ${url}`;
  let rec = byKey.get(key);
  if (!rec) {
    const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(b.coord.value);
    if (!m) continue;
    const n = perItem.get(qid) || 0;
    perItem.set(qid, n + 1);
    const label = b.itemLabel?.value;
    rec = {
      id: `wd-${qid}${n ? `-${n + 1}` : ''}`,
      name: label && label !== qid ? label : null,
      lat: m[2],
      lon: m[1],
      url,
      country: b.iso?.value,
      wikidata: qid,
      types: new Set(),
    };
    byKey.set(key, rec);
  }
  if (b.typeLabel?.value) rec.types.add(b.typeLabel.value);
}

const cams = [...byKey.values()].map(({ types, ...r }) => cam({ ...r, hints: types.size ? [...types] : undefined }));

await writeRaw(
  'wikidata',
  { licence: 'CC0-1.0', attribution: 'Wikidata', attributionUrl: 'https://www.wikidata.org/' },
  cams,
);
