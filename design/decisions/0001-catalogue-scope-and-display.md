# 0001: Catalogue scope, display and licence

Status: Proposed (2026-12-19). Taken as working defaults so the build can
start; they are the suggestions from `docs/research.md`.

## Context

The open sources give about 22 000 cameras. Half are traffic cameras, a third
are links to pages rather than images, and the largest source (OpenStreetMap)
is ODbL.

## Decision

1. **Traffic cameras are in the catalogue but off by default.** The map opens
   on the scenic categories; traffic is a layer the visitor switches on.
2. **Show a camera in place only when the source gives a direct image or
   stream** (`image`, `hls`, `youtube`). `page` cameras get a card that links
   out. Nothing is proxied or re-hosted.
3. **The published catalogue is ODbL**, because OSM data is merged in. The
   site shows per-camera attribution and an ODbL notice.
4. **Windy is not used for now.** A live "more cams nearby" lookup can come
   later; its data is never stored.

## Consequences

- The frontend needs a category filter with a default set, and two viewer
  modes (inline and link-out).
- Sources whose terms forbid hotlinking must be harvested as `page`.
- Anyone reusing `cams.json` inherits ODbL share-alike.
