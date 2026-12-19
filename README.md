# webcam

A site for finding public webcams around the world — for travel planning or
just looking around. Sibling project to [rrradio](https://github.com/MarkusSteinbrecher/rrradio).

Status: catalogue harvesting works, no frontend yet. See
[docs/research.md](docs/research.md) for the survey of webcam data sources and
the proposed architecture.

## Build the catalogue

Needs Node 20 or later, no dependencies.

```bash
npm run harvest   # one file per source in data/raw/
npm run catalog   # merge and de-duplicate into public/cams.json
```

Both outputs are generated and not committed. Hand-picked cameras go in
`data/curated.json` and win over harvested ones. Set `NPS_API_KEY` for regular
runs; without it the NPS harvester uses the rate-limited `DEMO_KEY`.
