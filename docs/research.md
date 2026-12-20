# Research: is there a "Radio Browser" for webcams?

_Status: 2026-12-19. First written from web search only; the open sources were
then called first-hand the same day (see "Verified first-hand" below). Licence
terms were not re-read and still need a check before launch._

## Short answer

No. There is no free, openly licensed, community-maintained webcam database
with an API comparable to [Radio Browser](https://www.radio-browser.info/).
The closest candidates all fail on licence:

| Candidate | What it is | Why it is not our Radio Browser |
|---|---|---|
| [Windy Webcams API](https://api.windy.com/webcams/docs) (ex webcams.travel) | Largest catalogue, worldwide, API v3 with key | Proprietary. Free tier: image URLs expire after 10–15 min, list offset capped at 10 000, images must link to windy.com, credit line required. Windy staff state redistribution is forbidden. Usable only as a live, client-side lookup — never as our catalogue. |
| [OpenWebcamDB](https://openwebcamdb-vwlaqcar.on-forge.com/api/docs) | "Thousands" of cams, API with key, stream types youtube/hls/iframe/mjpeg/image | Despite the name: non-commercial only, and the terms prohibit building competing directories/aggregators and redistributing the data. |
| EarthCam, SkylineWebcams, Webcamtaxi, … | Commercial directories | No open data, no API for third-party directories. |

So we assemble the catalogue ourselves, the way rrradio layers a curated
catalogue over Radio Browser — except here the "wide" layer is a merge of
several open sources instead of one.

## Open sources we can harvest

Ordered by value for a travel-oriented site.

| Source | Coverage | Licence | Access | Notes |
|---|---|---|---|---|
| **OpenStreetMap** `contact:webcam=*` (plus `surveillance=webcam`, `website`/`url` on camera nodes) | Worldwide, scenic + ski + harbour + city cams; 10 367 objects on taginfo (2026-12-19), plus 2 055 `surveillance=webcam` | ODbL — attribution + share-alike on the derived database | Overpass API | The nearest thing to a community webcam DB. Links are often pages, not direct images. [CartoCams](https://wiki.openstreetmap.org/wiki/CartoCams) already visualises it. We could also contribute back by mapping cams in OSM. |
| **Wikidata** property P4238 "webcam page URL" | Worldwide, landmarks/ski resorts/cities | CC0 | SPARQL | 763 statements, 704 with coordinates. Almost all are pages, not images. Gives labels in many languages. |
| **Finland — Digitraffic weathercams** | Whole country, road/weather cams | CC BY 4.0 ("Source: Fintraffic / Digitraffic") | `/api/weathercam/v1/stations`, images at `weathercam.digitraffic.fi/{id}.jpg` | No key. Send a `Digitraffic-User` header. 810 stations, 2 282 presets (one image per direction). Images refresh ~10 min. |
| **Québec — Transports Québec (Québec 511) cameras** | Whole province, 695 road cameras (205 around Montréal, 206 around Québec City) | CC BY 4.0 | WFS/GeoJSON on Données Québec, no key | Gives a player page per camera, not an image. The page forbids embedding (CSP `frame-ancestors`) and the site sits behind Cloudflare bot protection, so these are link-out only. Harvested by `tools/harvest/quebec511.mjs`. |
| **Singapore — data.gov.sg traffic-images** | Expressways + checkpoints | Singapore Open Data Licence (commercial use OK) | `api.data.gov.sg/v1/transport/traffic-images` | The v1 endpoint answered with only 8 cameras and no names (normally ~90): check the current v2 API before writing a harvester. |
| **Australia — Transport for NSW live traffic cameras** | NSW | CC BY | API with key | |
| **OpenTrafficCamMap** ([GitHub](https://github.com/AidanWelch/OpenTrafficCamMap)) | USA, 9 583 cameras (5 913 JPEG, 3 670 HLS), with lat/lon | Repo is MIT; the feeds belong to each state DOT | `cameras/USA.json` | Only 9 states so far (AL, CA, DE, HI, IN, KY, OH, TN, WA). Actively maintained (last commit 2026-12-19). Some states restrict reuse (e.g. PennDOT needs a licence agreement). |
| **US National Park Service** | US parks — scenic, exactly the travel use case | US public domain | `developer.nps.gov/api/v1/webcams` (free key; `DEMO_KEY` works for a single run) | 286 webcams, 234 active with coordinates. The API gives the webcam page and sometimes a still, not a live image URL. |
| Other government feeds | TfL JamCams (London, login required), Ontario 511, Ottawa, Maryland CHART, Seattle, Caltrans, WSDOT, Norway (Statens vegvesen), Hong Kong | Varies per publisher | Varies | Add one by one; check each licence. |
| **YouTube live streams** | The best scenic cams (beaches, cities, wildlife) | Embedding allowed via the official player if the channel permits it | Hand-curated; Data API `search?eventType=live` to discover | Video IDs change when a broadcast restarts, so store the channel and re-resolve. No open dataset with coordinates was found. |

## Verified first-hand (2026-12-19)

Harvesters for five sources live in `tools/harvest/`; `npm run harvest && npm
run catalog` builds `public/cams.json`. First run:

| Source | Harvested | In catalogue after de-duplication |
|---|---|---|
| OpenStreetMap | 10 313 | 9 438 |
| OpenTrafficCamMap | 9 583 | 9 303 |
| Digitraffic | 2 269 | 2 269 |
| Wikidata | 671 | 619 |
| NPS | 234 | 233 |
| **Total** | | **21 862** |

By kind: 11 086 direct images, 6 773 pages (link out), 3 743 HLS, 260 YouTube.

What this shows:

- **OSM is the backbone for travel cams**, about five times larger than the
  2020 figure suggested. But two thirds of its links are pages, 3 114 have no
  name, and almost none carry a country: the catalogue needs reverse
  geocoding and better category guesses (nearly all land in "scenic").
- Wikidata adds little on top of OSM.
- The public Overpass server returned 502 on the first try; the harvester
  falls back to mirrors.

### Enrichment (2026-12-19)

`tools/enrich.mjs` now fills country, place, name and category offline (see
[catalogue-schema.md](catalogue-schema.md#build-steps)). Two datasets are
vendored in `data/geo/`, both retrieved 2026-12-19 and prepared by
`tools/geodata/prepare.mjs`:

| Dataset | Use | Licence | Size |
|---|---|---|---|
| [Natural Earth](https://www.naturalearthdata.com/) 1:10m Admin 0 – Countries | Country from coordinates | Public domain | 1.8 MB gzip (simplified to ~300 m, 239 countries) |
| [GeoNames](https://www.geonames.org/) cities1000, without city districts | Place and fallback names | CC BY 4.0: credit "GeoNames" | 1.8 MB gzip (162 533 places) |

The catalogue carries both in its `credits` list; the site must show the
GeoNames credit.

On the same raw data as the table above (21 862 cameras):

| | Before | After |
|---|---|---|
| Cameras without country | 9 299 | 0 |
| Cameras without name | 2 698 | 3 (URL is a bare IP address) |
| Cameras without place | 15 967 | 1 797 |
| OSM categories | scenic 9 371, traffic 22, airport 25, city 8, mountain 6, harbour 6 | traffic 4 102, scenic 3 864, weather 622, mountain 326, city 255, harbour 117, beach 67, airport 63, wildlife 22 |

Known limits: Natural Earth borders can be 2–3 km off (Teno river, Lac de
Vonnes), so within 3 km of the source's own country the source wins; the
Vatican is a tiny outline in Natural Earth, so cameras on St Peter's Square
come out as `IT`. The OSM numbers above come from records harvested before the
harvester kept OSM tags; the tag rules take effect at the next OSM harvest
(two Overpass attempts on 2026-12-19 failed with 502/504 on all mirrors).
`public/cams.json` grew from 5.8 MB to 6.3 MB (0.95 MB gzip), mostly from `place`.

## Windy as a live lookup (terms read 2026-12-19)

Allowed on the free tier, with conditions. Windy data may never enter this
catalogue; it can only be fetched when a visitor looks at an area and shown
with Windy's own player.

- The API key may not be published, so a static site needs a small proxy
  (for example a Cloudflare Worker) that holds the key and only passes
  map-area queries.
- No storing or redistributing of Windy data, and staff say no caching.
- Attribution "Webcams provided by windy.com — add a webcam" with both links,
  and every image linked to Windy.
- Embed only the `player` URLs the API returns; their ads must stay.
- Query only what visitors look at; no sweeps.
- Free tier: small images, image URLs valid 10 to 15 minutes, no published
  request limit. Professional is 9,990 € a year.
- Endpoint for a map: `GET /webcams/api/v3/map/clusters` with a bounding box
  and zoom.

Open questions for Windy: whether a domain-restricted key in browser code is
acceptable, whether a proxy may cache for a few minutes, and the request
limits of the free tier.

## Turning page links into pictures (2026-12-20)

`tools/resolve.mjs` and its host rules, applied by the catalogue build:

- 1,009 page links became cameras shown in place: 664 URLs that answer with
  an image although they look like pages (Ottawa traffic 348, ctroads.org 80,
  fl511.com 42, Land Oberösterreich 38, …), plus host rules for
  foto-webcam.eu, Caltrans, feratel and roundshot players.
- 889 link-outs now carry a preview picture taken from the page's og:image.
- 1,721 of 6,406 pages did not answer (403, 404, bad certificates, timeouts).
- Not solved: USGS river cameras (806, a single-page app with no picture in
  the HTML) and the wind-station sites.

## Things to stay away from

- Insecam, Shodan-style scanners (`scan-for-webcams`), Opentopia: these list
  unsecured private cameras. Not public webcams; legal and ethical problem.
- Scraping commercial directories.

## Recommended shape of the project

1. **Catalogue as data in the repo** (like `data/stations.yaml` in rrradio):
   one normalised record per camera — id, name, lat/lon, country, place,
   category (scenic, beach, mountain/ski, city, harbour, airport, traffic,
   wildlife, weather), kind (`image` | `hls` | `youtube` | `iframe` | `page`),
   URL, refresh interval, source, licence, attribution.
2. **One harvester per source** under `tools/harvest/`, run on a schedule in
   GitHub Actions; a build step merges and de-duplicates them into
   `public/cams.json`. Hand-curated cams win over harvested ones.
3. **Health probe** (as in rrradio): drop cams whose image/stream is dead or
   frozen.
4. **Frontend** in the rrradio style: Vite + TypeScript, vanilla DOM, Leaflet
   map, hls.js; search by place, filter by category/country, favourites in
   localStorage, static deploy to GitHub Pages.
5. **Per-camera attribution** shown in the viewer, and an ODbL notice if OSM
   data is included.

## Open decisions

- **Scope:** traffic cams are the bulk of open data but the least interesting
  for travel. Suggestion: include them, but default the UI to scenic
  categories and keep traffic as an opt-in layer.
- **Hotlinking:** showing a source's image directly vs. linking out. Fine for
  CC BY / public-domain feeds; for OSM/Wikidata page links we should link out
  or embed only where the operator offers an embed.
- **Windy:** optionally add as a live "more cams nearby" lookup with its
  required attribution, never stored. Needs an API key and a careful read of
  the current terms.
- **Database licence:** if OSM data is merged in, the published catalogue is
  ODbL.

## Sources

- https://api.windy.com/webcams/docs
- https://api.windy.com/webcams/pricing
- https://account.windy.com/agreements/windy-api-webcams-terms-of-use
- https://community.windy.com/topic/36702/question-about-professional-use-of-webcams-export-all-webcams-json-endpoint
- https://openwebcamdb-vwlaqcar.on-forge.com/api/docs
- https://wiki.openstreetmap.org/wiki/Webcams
- https://wiki.openstreetmap.org/wiki/Key:contact:webcam
- https://wiki.openstreetmap.org/wiki/CartoCams
- https://lists.openstreetmap.org/pipermail/tagging/2020-September/055258.html
- https://www.digitraffic.fi/en/terms-of-service/
- https://www.digitraffic.fi/en/support/instructions
- https://data.gov.sg/datasets/354/view
- https://opendata.transport.nsw.gov.au/dataset/live-traffic-cameras
- https://github.com/AidanWelch/OpenTrafficCamMap
- https://arc.lib.montana.edu/national-park-service-webcams/
- https://data.london.gov.uk/dataset/tfl-live-traffic-cameras
- https://www.pa.gov/services/penndot/request-access-to-transportation-related-data-feeds.html
