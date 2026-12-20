# Catalogue schema

`public/cams.json` is `{ built, count, sources, credits, cams }`. `sources` maps a source
name to `{ licence, attribution, attributionUrl, harvested, count }`. `credits`
lists the datasets enrichment used, each `{ name, use, licence, attribution,
attributionUrl }`: GeoNames (place names, CC BY 4.0, must be credited) and
Natural Earth (country borders, public domain). Each entry of `cams` is one camera:

| Field | Required | Meaning |
|---|---|---|
| `id` | yes | Stable, prefixed by source: `osm-n123`, `fi-C0150301`, `nps-…` |
| `name` | yes after enrichment | Display name; harvesters may leave it `null` |
| `lat`, `lon` | yes | WGS84, 5 decimals |
| `kind` | yes | `image` (still that refreshes), `hls`, `youtube`, `iframe`, `page` (link out only) |
| `url` | yes | What `kind` describes |
| `source` | yes | Added by the build: `curated` or the harvester name |
| `country` | after enrichment | ISO 3166-1 alpha-2, upper case |
| `region`, `place` | no | State/province, and town or park |
| `category` | yes | `scenic`, `beach`, `mountain`, `city`, `harbour`, `airport`, `traffic`, `wildlife`, `weather` |
| `refresh` | no | Seconds between new images, for `image` |
| `thumbnail`, `homepage`, `description` | no | |
| `group` | no | Shared by several views of one camera site |
| `osm`, `wikidata` | no | Back-reference, e.g. `node/123`, `Q42` |

Empty and `null` fields are left out of `public/cams.json`.

## Build steps

`npm run catalog` (`tools/build-catalog.mjs`):

1. **Merge** `data/curated.json` and `data/raw/*.json`, de-duplicated by URL.
2. **Drop dead cameras** (`tools/health-filter.mjs`): if `data/health.json`
   exists (`{ checked, cams: { "<id>": { fails, last } } }`, written by
   `tools/probe.mjs`), cameras with `fails >= 3` are left out.
3. **Enrich** (`tools/enrich.mjs`), offline:
   - `country` from the coordinates: point in polygon on Natural Earth 1:10m
     countries (`data/geo/countries.json.gz`); the source's own country is kept
     within 3 km of its border (Natural Earth borders can be that far off) and
     when the point is in no polygon; otherwise the nearest country within 50 km
     (coastal and island cameras).
   - `place`, when missing: OSM address tags, else the nearest GeoNames place
     with 1000+ inhabitants within 10 km (`data/geo/places.tsv.gz`).
   - `name`, when missing: OSM `name:en`/`official_name`/`alt_name`, a short
     OSM description, the place from the address tags, the operator, the
     nearest GeoNames place ("Zell", or "Near Zell" when more than 3 km away,
     up to 25 km), else the URL's host name. Bare IP addresses are not used,
     so a few cameras can stay without a name.
   - `category`, when the source gave none or only `scenic`: strong OSM tags
     (`aerialway`, `aeroway`, `natural=beach`, …), known road-authority hosts,
     multilingual keywords in the record's own text, weather-network hosts,
     keywords in the URL, weak OSM tags (`place=town`, `ele >= 1500`), else
     `scenic`. The rule tables are at the top of the category section of
     `tools/enrich.mjs`; tests in `tools/enrich.test.mjs`.

Harvesters may add fields only enrichment reads, which the build drops:
`tags` (OSM key/values, see `KEEP_TAGS` in `tools/harvest/osm.mjs`) and
`hints` (free text, e.g. Wikidata class labels such as "ski resort").

`node tools/enrich.mjs <lat> <lon>` prints the country and nearest place for a
point; `node tools/enrich.mjs` alone re-enriches `public/cams.json` in place.
`data/geo/` is regenerated with `tools/geodata/prepare.mjs` (sources and
licences in its header).

## Page links that can be shown

A harvester may only know the page a camera is on (`kind: "page"`). The build
upgrades those where it can: `HOST_RULES` in `tools/resolve.mjs` rewrite known
hosts offline, and `data/resolved.json` (written by `npm run resolve`, one
polite GET per page camera) records pages that answer with an image and
preview pictures for the rest. `iframe` is only for player pages their
operator offers for embedding.

## Writing a harvester

One file per source in `tools/harvest/<source>.mjs`, Node 20+, no
dependencies. Use `fetchJson`, `cam` and `writeRaw` from `lib.mjs`;
[digitraffic.mjs](../tools/harvest/digitraffic.mjs) is the shortest example.
`cam()` drops records without an id, URL or valid coordinates. `writeRaw()`
takes the source's `licence`, `attribution` and `attributionUrl`. Set
`category` only when the source knows it (a traffic feed); otherwise leave it
out and let enrichment guess, giving it `tags` or `hints` if the source has
them. Then:

1. add `harvest:<source>` and the source name in the `harvest` loop in `package.json`;
2. add the source to `SOURCE_ORDER` in `tools/build-catalog.mjs` (earlier wins on duplicate URLs);
3. add a row to "Verified first-hand" in `docs/research.md` with the count.

API keys come from environment variables, never from the repo. Send no
personal details in headers; the default User-Agent is generic.
