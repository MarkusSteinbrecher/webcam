# UI anatomy — webcam

The names for this project's screens, regions, components and parts, and how its tokens map to the shared roles. The shared words are defined in HQ (`~/Code/hq/ui/vocabulary.md`); this page only adds what is specific to this project.

Use it to phrase and to read change requests: `<screen> › <region> › <component> › <part>: <property> → <role or step>`.

When a screen is restructured, update its table in the same change.

## Root

One screen, **Map**. Markup in `index.html`, behaviour in `src/main.ts`, styles in `src/app.css`.

| Name | What it is | Code |
|---|---|---|
| top bar | Brand, search field, theme button, about button | `header.app-topbar` (`.sd-nav`) |
| panel | Side column on wide screens; bottom sheet on phones (under 768px). Shows either the browse view or the camera view | `aside#panel.app-panel`, `src/sheet.ts` |
| content | The map, filling everything beside or behind the panel | `main#map.app-map`, `src/map.ts` |
| about sheet | Modal dialog: what the site is, sources and licences, ODbL notice, map credits, privacy | `dialog#about.app-about`, `src/about.ts` |

## Map

| Region | What it is | Code |
|---|---|---|
| top bar › brand | Accent square (mark) and the name; on phones the name is hidden and only the mark shows | `.app-brand`, `.app-brand__mark` |
| top bar › search field | Filters the map and the list by name, place, region or country while typing; Enter fits the map to the results | `form.app-search`, `#search` |
| panel › handle | Phones only: grip at the top of the sheet. Tap toggles peek and half; drag snaps to peek, half or full | `#sheet-handle.app-panel__handle` |
| panel › browse view | Count, filters, legend, list, footer | `section#browse.app-browse` |
| browse view › section header | Count of cameras after filtering (title) with a trailing "Fit map" button | `.app-browse__head` |
| browse view › filters | Category chips, country select, favourites chip | `.app-filters`, `#category-chips`, `#country`, `#favourites-only` |
| browse view › legend | What the three pin shapes mean | `.app-legend` |
| browse view › list | Cameras in view nearest the map centre first, or search results, or the cameras stacked on one spot; at most 150 rows | `.app-list-head`, `ul#list.sd-list` |
| browse view › empty state | Message when the list is empty or capped | `#list-empty.app-empty` |
| browse view › footer | ODbL notice, the catalogue's `credits` (GeoNames, Natural Earth) and the about link | `.app-panel__footer` |
| panel › camera view | One camera: bar, title, media, status line, details | `section#viewer.app-viewer`, `src/viewer.ts` |
| camera view › bar | Leading "List" (back) button; trailing favourite and close buttons | `.app-viewer__bar` |
| camera view › media | The live image, video, YouTube player, link-out card, or error notice | `#viewer-media.app-viewer__media` |
| camera view › status line | "Updated 12:01 · refreshes every 60 s", "Live stream, muted", … | `#viewer-status.app-viewer__status` |
| camera view › details | Kind and category, description, source links, attribution | `#viewer-details.app-viewer__details` |
| content › map controls | Zoom buttons (top trailing) and the attribution line (bottom trailing) | Leaflet controls, restyled in `app.css` |

Components and their parts:

| Component | Parts | Type and space |
|---|---|---|
| chip (category, favourites) | label, count, glyph (favourites: heart). States: default, selected (`aria-pressed`, accent tint + accent border) | label: `label` · count: `caption` · height: control sm (md in the filter row) · gap: space 2 |
| camera row | leading accessory (pin), title, detail (location · kind), trailing accessory (heart when favourite). Selected: accent tint | title: `label` · detail: `caption` · `.sd-list-row` |
| pin | One camera on the map or in a row. Filled dot = shown here; hollow = opens the source site; square = traffic; larger accent dot = selected | size: space 4 (selected space 6) · ring: rule strong in `--bg-raised` |
| cluster | Several cameras; shows the count (1.2k above 1000). Click zooms in; at the deepest zoom (19) it lists the cameras stacked on that spot | count: `label` · size: space 6 / 8 / 10 / 12 by count |
| link-out card | Optional thumbnail, reason text, primary button "Open on host" | text: `body` muted · inset: space 4 · `--bg-surface` |
| error notice | Icon, title "The image did not load." etc., link to the source | `.sd-notice[data-tone="bad"]` |

## Token mapping

The shared roles are SteinerDesign's tokens (table in the `ui` skill, `references/web.md`). SteinerDesign is vendored from tag **v1.1.0** in `src/vendor/steinerdesign/` and imported by `src/main.ts`; the icons come from its `assets/icons` (`src/icons.ts`).

Project-level custom properties in `src/app.css`, all built from tokens:

| Property | Value | Used for |
|---|---|---|
| `--panel-width` | 4 × space 24 (384px) | side column width, search field max width |
| `--sheet-peek` | space 24 + space 12 + space 2 (152px) + safe area | phone sheet, collapsed: handle, count, chips, country row |
| `--sheet-half` | 60% of the area under the top bar | phone sheet, half open; opening a camera raises it to this |
| `--sheet-full` | 100% minus space 4 | phone sheet, fully open |

Not on tokens, with the reason next to them in the code: the CSS filters that tone down and invert the OpenStreetMap tiles, and the favicon's fill.

## Where the project stands (2026-12-19)

- Every colour, type, space, radius and shadow in `app.css` is a SteinerDesign role or step. The stylelint config from the design system is not wired up yet.
- Checked at 1440×900 and 375×812, light and dark.
