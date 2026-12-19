# Research: is there a "Radio Browser" for webcams?

_Status: 2026-12-19. Based on web search only — the APIs below could not be
called from the cloud session that wrote this (network policy), so counts,
response shapes and terms marked "verify" still need a first-hand check._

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
| **OpenStreetMap** `contact:webcam=*` (plus `surveillance=webcam`, `website`/`url` on camera nodes) | Worldwide, scenic + ski + harbour + city cams; ~1 800 uses in 2020, more now (verify on taginfo) | ODbL — attribution + share-alike on the derived database | Overpass API | The nearest thing to a community webcam DB. Links are often pages, not direct images. [CartoCams](https://wiki.openstreetmap.org/wiki/CartoCams) already visualises it. We could also contribute back by mapping cams in OSM. |
| **Wikidata** property P4238 "webcam page URL" | Worldwide, landmarks/ski resorts/cities | CC0 | SPARQL | Count unverified. Gives coordinates, labels in many languages, images. |
| **Finland — Digitraffic weathercams** | Whole country, road/weather cams | CC BY 4.0 ("Source: Fintraffic / Digitraffic") | `/api/weathercam/v1/stations`, images at `weathercam.digitraffic.fi/{id}.jpg` | No key. Send a `Digitraffic-User` header. Images refresh ~10 min. |
| **Singapore — data.gov.sg traffic-images** | Expressways + checkpoints | Singapore Open Data Licence (commercial use OK) | `api.data.gov.sg/v1/transport/traffic-images` | Rate limits / API keys being rolled out. |
| **Australia — Transport for NSW live traffic cameras** | NSW | CC BY | API with key | |
| **OpenTrafficCamMap** ([GitHub](https://github.com/AidanWelch/OpenTrafficCamMap)) | USA, 9 583 cameras (5 913 JPEG, 3 670 HLS), with lat/lon | Repo is MIT; the feeds belong to each state DOT | `cameras/USA.json` | Verified first-hand. Actively maintained (last commit 2026-12-19). Some states restrict reuse (e.g. PennDOT needs a licence agreement). |
| **US National Park Service** | US parks — scenic, exactly the travel use case | US public domain | NPS Data API `/webcams` (free key; endpoint to verify) | |
| Other government feeds | TfL JamCams (London, login required), Ontario 511, Ottawa, Maryland CHART, Seattle, Caltrans, WSDOT, Norway (Statens vegvesen), Hong Kong | Varies per publisher | Varies | Add one by one; check each licence. |
| **YouTube live streams** | The best scenic cams (beaches, cities, wildlife) | Embedding allowed via the official player if the channel permits it | Hand-curated; Data API `search?eventType=live` to discover | Video IDs change when a broadcast restarts, so store the channel and re-resolve. No open dataset with coordinates was found. |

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
