// Wikidata: items with P4238 "webcam page URL" and a coordinate. CC0.
import { cam, fetchJson, writeRaw } from './lib.mjs';

const QUERY = `
SELECT ?item ?itemLabel ?url ?coord ?iso WHERE {
  ?item wdt:P4238 ?url ; wdt:P625 ?coord .
  OPTIONAL { ?item wdt:P17 ?c . ?c wdt:P297 ?iso }
  SERVICE wikibase:label { bd:serviceParam wikibase:language "en,de,fr,es,it,mul" }
}`;

const data = await fetchJson(
  'https://query.wikidata.org/sparql?' + new URLSearchParams({ format: 'json', query: QUERY }),
  { headers: { Accept: 'application/sparql-results+json' } },
);

const seen = new Set();
const cams = [];
for (const b of data.results.bindings) {
  const qid = b.item.value.split('/').pop();
  const url = b.url.value;
  const key = `${qid} ${url}`;
  if (seen.has(key)) continue; // several coordinates or countries on one item
  const n = [...seen].filter((k) => k.startsWith(`${qid} `)).length;
  seen.add(key);
  const m = /Point\(([-\d.eE]+) ([-\d.eE]+)\)/.exec(b.coord.value);
  if (!m) continue;
  const label = b.itemLabel?.value;
  cams.push(
    cam({
      id: `wd-${qid}${n ? `-${n + 1}` : ''}`,
      name: label && label !== qid ? label : null,
      lat: m[2],
      lon: m[1],
      url,
      country: b.iso?.value,
      category: 'scenic',
      wikidata: qid,
    }),
  );
}

await writeRaw(
  'wikidata',
  { licence: 'CC0-1.0', attribution: 'Wikidata', attributionUrl: 'https://www.wikidata.org/' },
  cams,
);
