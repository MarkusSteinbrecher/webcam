# Catalogue schema

`public/cams.json` is `{ built, count, sources, cams }`. `sources` maps a source
name to `{ licence, attribution, attributionUrl, harvested, count }`. Each
entry of `cams` is one camera:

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

## Writing a harvester

One file per source in `tools/harvest/<source>.mjs`, Node 20+, no
dependencies. Use `fetchJson`, `cam` and `writeRaw` from `lib.mjs`;
[digitraffic.mjs](../tools/harvest/digitraffic.mjs) is the shortest example.
`cam()` drops records without an id, URL or valid coordinates. `writeRaw()`
takes the source's `licence`, `attribution` and `attributionUrl`. Then:

1. add `harvest:<source>` and the source name in the `harvest` loop in `package.json`;
2. add the source to `SOURCE_ORDER` in `tools/build-catalog.mjs` (earlier wins on duplicate URLs);
3. add a row to "Verified first-hand" in `docs/research.md` with the count.

API keys come from environment variables, never from the repo. Send no
personal details in headers; the default User-Agent is generic.
