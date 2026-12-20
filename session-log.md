# Session log

## 2026-12-19: sources verified, catalogue harvesters

**Done**
- Called the open sources from `docs/research.md` first-hand and recorded the
  real counts there (OSM `contact:webcam` has 10 367 objects, not ~1 800).
- Added harvesters in `tools/harvest/` for OSM (Overpass, with mirror
  fallback), Wikidata, Digitraffic, NPS and OpenTrafficCamMap, and
  `tools/build-catalog.mjs`, which merges them with `data/curated.json` into
  `public/cams.json`. First build: 21 862 cams.
- `data/raw/` and `public/cams.json` are generated and gitignored.

**Open**
- Decisions from the research doc: scope of traffic cams, hotlinking vs.
  linking out, Windy lookup, ODbL for the published catalogue.
- OSM records: reverse-geocode country/place, name the 3 114 unnamed ones,
  better category guesses.
- Singapore: v1 API returned only 8 cameras; check the v2 API.
- Re-read each source's licence terms; OpenTrafficCamMap feeds are under
  per-state terms.
- No health probe, no scheduled harvest (GitHub Actions), no frontend, no
  devhub registry entry and no HQ project page yet.

## 2026-12-19 (later): plan, issues, agents started

**Done**
- `docs/implementation-plan.md`, `docs/catalogue-schema.md` and ADR 0001
  (scope, display, licence; status Proposed).
- GitHub issues #1–#11: #1–#3 are milestone 1, #4–#9 carry the `handover`
  label, #10–#11 are for later.
- Registered `webcam` in devhub on port 5182 (`http://webcam.localhost`).

**Open**
- Milestone 1 work packages #1–#3 (started with Opus 5.5 agents).
- ADR 0001 needs a yes or changes.

## 2026-12-19 (night): milestone 1 built by three agents

**Done**
- Frontend (#1): Vite + TypeScript, Leaflet with supercluster, hls.js on
  demand, SteinerDesign vendored in `src/vendor/`. Map, camera view per kind,
  search, category and country filters, favourites, About with sources,
  credits and ODbL. Names in `docs/ui-anatomy.md`. Checked in Chrome at
  1440 and 375 px, light and dark.
- Enrichment (#2): `tools/enrich.mjs` fills country (Natural Earth polygons),
  name and place (GeoNames) and category for every camera during
  `npm run catalog`. Datasets in `data/geo/`.
- Operations (#3): `tools/probe.mjs` with `data/health.json`,
  `tools/check-catalog.mjs`, workflows `harvest.yml` (weekly harvest, probe,
  Pages deploy) and `ci.yml`.
- Harvester fixes: relative URLs are rejected; doubled host in NPS thumbnails.
- Checks: typecheck clean, 23 frontend tests and 89 tool tests pass, build ok.

**Open**
- Workflows have never run. Owner: Settings → Pages → Source "GitHub
  Actions"; optional `NPS_API_KEY` secret; then run "Harvest and deploy" once.
- OSM tag-based category rules have not run on real data (Overpass failed on
  every attempt); the next successful harvest is the first real run.
- Map tiles are OSM's standard tiles (light use only): pick a keyed or
  self-hostable provider before launch.
- Not checked: Safari HLS, a real phone, the build under `/webcam/`.
- Probe: a timeout counts as dead, from a single vantage point.
- About 440 OSM entries on wind-station sites are "weather" and may show no
  camera.

## 2026-12-19 (late): pushed, Mac mini set up

**Done**
- Milestone 1 committed and pushed (3b70a2b).
- Mac mini: repo cloned to `~/Code/webcam`, `npm ci`, harvested data copied
  from the MacBook, catalogue built, devhub registry updated and rendered.

**Open**
- `devhub always webcam` on the mini needs sudo; run it in a terminal there.
- The mini cannot pull from GitHub over SSH (keychain locked, `gh` token
  invalid); the devhub commit was sent to it directly over SSH.

## 2026-12-20: Montréal and Québec City as a test case

**Done**
- Before: 4 cameras around Montréal, 1 around Québec City, all link-outs.
- Added `tools/harvest/quebec511.mjs` (Transports Québec, CC BY 4.0): 695
  cameras, 205 around Montréal and 206 around Québec City. Now 209 and 207.
- The viewer can show `iframe` cameras in place (operator embeds).

**Found**
- Québec 511 cameras cannot be shown in place: the feed gives a player page,
  the page forbids embedding (CSP `frame-ancestors`), and the site is behind
  Cloudflare bot protection. They stay link-outs.
- Ville de Montréal's own camera dataset is no longer public on its portal,
  and its camera pages return 403 to scripts. Ville de Québec's webcam page
  is gone (404).
- Scenic cameras in both cities are on commercial platforms (SkylineWebcams,
  Skaping, Windy, EarthCam), not in any open dataset.

**Open**
- How to get cameras that show in place: Windy's API and player, host rules
  that turn known page links into images or embeds, curated YouTube (#8).

## 2026-12-20 (later): page links to pictures, Windy terms

**Done**
- `tools/resolve.mjs`: host rules plus a one-GET check of every page camera;
  results in `data/resolved.json`, applied by the build. 1,009 page links are
  now shown in place and 889 link-outs have a preview picture. Catalogue:
  image 11,939, page 6,464, hls 3,742, youtube 260, iframe 137.
- Windy terms read first-hand (summary in `docs/research.md`): a live lookup
  is allowed on the free tier with conditions; needs a key and a small proxy.

**Open**
- Embedded players (feratel, roundshot) load in the frame but could not be
  seen in the test browser's screenshots; look at one in a normal browser.
- `npm run resolve` is not in the weekly workflow yet.
- USGS river cameras (806) still link out.
- Windy: decision, API key, proxy.

## 2026-12-20 (evening): hidden traffic note

- Committed and pushed the Québec 511 and resolver work (`4c4e08e`); the Mac mini pulled it, harvested Québec 511 and rebuilt its catalogue. `devhub always webcam` is now set on the mini.
- Added a note under the camera count: "16,390 traffic cameras are hidden, N of them in view." with a "Show them" button that switches the traffic category on. Files: `index.html`, `src/main.ts`, `src/map.ts`, `src/app.css` (`9bf2439`, pushed, on the mini).
- Looked at "more cameras in the list than on the map": counts match, the map groups cameras into numbered circles. A smaller cluster radius (36) made the circles overlap over Europe, so it stays at 56.
- Open: scenic cameras for Montréal and Québec City need Windy (API key from Markus, small proxy).
