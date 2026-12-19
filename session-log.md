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
