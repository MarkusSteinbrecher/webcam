# Implementation plan

_2026-12-19. Live state is in the GitHub issues and `session-log.md`; this page
is the shape of the work._

Goal: a static site where you find public webcams on a map, for travel
planning or just looking around. Working defaults for scope, display and
licence are in [ADR 0001](../design/decisions/0001-catalogue-scope-and-display.md).

## Pipeline

```
tools/harvest/*.mjs -> data/raw/<source>.json ─┐
data/curated.json ─────────────────────────────┼─> build-catalog (merge, enrich,
data/health.json (from tools/probe.mjs) ───────┘   drop dead) -> public/cams.json -> site
```

Record format and how to add a source: [catalogue-schema.md](catalogue-schema.md).

## Milestone 1: a usable site

Three work packages with separate files, so they can run in parallel.

| # | Work package | Owns | Issue |
|---|---|---|---|
| 1 | **Frontend**: Vite + TypeScript, vanilla DOM, Leaflet with clustering, hls.js, SteinerDesign. Map, viewer, search, category/country filter, favourites, attribution. | `index.html`, `src/`, `vite.config.ts`, `tsconfig.json`, dependencies in `package.json` | #1 |
| 2 | **Enrichment**: country from coordinates (offline), names for unnamed cameras, better categories. | `tools/enrich.mjs`, `tools/build-catalog.mjs`, `tools/harvest/osm.mjs`, tests | #2 |
| 3 | **Operations**: health probe, weekly harvest and Pages deploy in GitHub Actions. | `tools/probe.mjs`, `.github/workflows/` | #3 |

Contract between them: the frontend reads only `public/cams.json` in the
documented schema and must cope with missing `name` and `country`. The build
reads `data/health.json` if present. The deploy workflow runs
`npm ci && npm run harvest && npm run catalog && npm run build` and publishes `dist/`.

Done when the site is live on GitHub Pages with the five current sources.

## Milestone 2: more and better cameras

Self-contained, can be handed to another agent (label `handover`):

| Issue | What |
|---|---|
| #4 | Harvester: Singapore traffic images |
| #5 | Harvester: Transport for NSW |
| #6 | Harvester: Norway, Statens vegvesen |
| #7 | Harvester: Hong Kong traffic snapshots |
| #8 | Curated YouTube live cams and channel resolver |
| #9 | Licence audit of all sources (needed before launch) |

## Later

- #10 Windy "more cams nearby" lookup (deferred by ADR 0001).
- #11 Shareable camera links and place pages.
- Contributing cameras back to OpenStreetMap.
