import L from 'leaflet';
import Supercluster from 'supercluster';
import { displayName } from './catalog';
import type { Cam } from './types';

type PointProps = { i: number };
type ClusterProps = PointProps & { cluster?: boolean; point_count?: number; cluster_id?: number };

// OpenStreetMap's standard tiles: no key, attribution required, light use only
// (https://operations.osmfoundation.org/policies/tiles/). CARTO basemaps now
// answer "API key required". The dark theme is the same tiles through a CSS
// filter (app.css, .app-map[data-map-theme]).
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors';

/** Clustering runs up to the map's deepest zoom, so cameras on the same spot
 *  stay one cluster; a click on it at that zoom lists them. */
const CLUSTER_MAX_ZOOM = 19;

export interface CamMapEvents {
  /** A single camera marker was activated. */
  select: (cam: Cam) => void;
  /** Several cameras share one spot and cannot be split by zooming. */
  stack: (cams: Cam[]) => void;
  /** The visible area changed. */
  move: () => void;
}

/**
 * Leaflet map with supercluster clustering. Only the clusters and points in
 * the current view exist as DOM markers, so 22 000 cameras stay smooth.
 */
export class CamMap {
  readonly map: L.Map;
  private layer = L.layerGroup();
  private index = new Supercluster<PointProps, PointProps>({ radius: 56, maxZoom: CLUSTER_MAX_ZOOM });
  private cams: Cam[] = [];
  private selected: Cam | null = null;

  constructor(
    el: HTMLElement,
    theme: 'light' | 'dark',
    private on: CamMapEvents,
    attributionPrefix: string,
  ) {
    const narrow = el.clientWidth < 600;
    this.map = L.map(el, {
      center: [35, 10],
      zoom: narrow ? 2 : 3,
      minZoom: 2,
      maxZoom: 19,
      worldCopyJump: true,
      zoomControl: false,
      attributionControl: false,
    });
    L.control.zoom({ position: 'topright' }).addTo(this.map);
    L.control.attribution({ position: 'bottomright', prefix: attributionPrefix }).addTo(this.map);
    L.tileLayer(TILE_URL, {
      attribution: TILE_ATTRIBUTION,
      maxZoom: 19,
    }).addTo(this.map);
    this.setTheme(theme);
    this.layer.addTo(this.map);
    this.map.on('moveend', () => {
      this.render();
      this.on.move();
    });
  }

  setTheme(theme: 'light' | 'dark'): void {
    this.map.getContainer().dataset.mapTheme = theme;
  }

  setCams(cams: Cam[]): void {
    this.cams = cams;
    this.index.load(
      cams.map((cam, i) => ({
        type: 'Feature' as const,
        properties: { i },
        geometry: { type: 'Point' as const, coordinates: [cam.lon, cam.lat] },
      })),
    );
    this.render();
  }

  /** Highlights a camera; it is drawn even when the filters hide it. */
  setSelected(cam: Cam | null): void {
    this.selected = cam;
    this.render();
  }

  /** Cameras of the current set whose position is inside the visible area. */
  camsInView(): Cam[] {
    const b = this.map.getBounds();
    return this.cams.filter((c) => b.contains([c.lat, c.lon]) || b.contains([c.lat, c.lon + 360]) || b.contains([c.lat, c.lon - 360]));
  }

  center(): L.LatLng {
    return this.map.getCenter();
  }

  focus(cam: Cam): void {
    const zoom = Math.max(this.map.getZoom(), 11);
    this.map.flyTo([cam.lat, cam.lon], zoom, { duration: 0.6 });
  }

  fitTo(cams: Cam[]): void {
    if (!cams.length) return;
    if (cams.length === 1) {
      this.focus(cams[0]);
      return;
    }
    const bounds = L.latLngBounds(cams.map((c) => [c.lat, c.lon] as L.LatLngTuple));
    this.map.flyToBounds(bounds, { padding: [32, 32], maxZoom: 12, duration: 0.6 });
  }

  invalidate(): void {
    this.map.invalidateSize();
  }

  private render(): void {
    const b = this.map.getBounds();
    const zoom = Math.round(this.map.getZoom());
    // supercluster wraps longitudes and handles a box across the antimeridian.
    const box: [number, number, number, number] = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    const features = this.index.getClusters(box, zoom) as Array<{
      properties: ClusterProps;
      geometry: { coordinates: number[] };
    }>;

    this.layer.clearLayers();
    for (const f of features) {
      const [lon, lat] = f.geometry.coordinates;
      const p = f.properties;
      if (p.cluster && p.cluster_id !== undefined) {
        this.layer.addLayer(this.clusterMarker(lat, lon, p.cluster_id, p.point_count ?? 0));
      } else {
        this.layer.addLayer(this.camMarker(this.cams[p.i]));
      }
    }
    // The selected camera may be outside the filter (a deep link, a stacked spot).
    // Inside a cluster it is drawn on top of the cluster, so it never disappears.
    const sel = this.selected;
    if (sel && !features.some((f) => !f.properties.cluster && this.cams[f.properties.i]?.id === sel.id)) {
      this.layer.addLayer(this.camMarker(sel));
    }
  }

  private clusterMarker(lat: number, lon: number, clusterId: number, count: number): L.Marker {
    const size = count < 10 ? 's' : count < 100 ? 'm' : count < 1000 ? 'l' : 'xl';
    const label = count >= 10000 ? `${Math.round(count / 1000)}k` : count >= 1000 ? `${(count / 1000).toFixed(1)}k` : String(count);
    const marker = L.marker([lat, lon], {
      icon: L.divIcon({
        className: 'app-cluster',
        html: `<span class="app-cluster__dot" data-size="${size}">${label}</span>`,
        iconSize: [0, 0],
      }),
      keyboard: true,
      title: `${count} cameras`,
      alt: `${count} cameras`,
    });
    marker.on('click', () => {
      const next = this.index.getClusterExpansionZoom(clusterId);
      if (next > CLUSTER_MAX_ZOOM || this.map.getZoom() >= CLUSTER_MAX_ZOOM) {
        const leaves = this.index.getLeaves(clusterId, Infinity).map((l) => this.cams[l.properties.i]);
        this.on.stack(leaves);
      } else {
        this.map.flyTo([lat, lon], Math.min(next, this.map.getMaxZoom()), { duration: 0.5 });
      }
    });
    return marker;
  }

  private camMarker(cam: Cam): L.Marker {
    const traffic = cam.category === 'traffic';
    const linkOut = cam.kind === 'page' || cam.kind === 'iframe';
    const selected = cam.id === this.selected?.id;
    const marker = L.marker([cam.lat, cam.lon], {
      icon: L.divIcon({
        className: 'app-pin',
        html: `<span class="app-pin__dot"${traffic ? ' data-shape="square"' : ''}${linkOut ? ' data-hollow' : ''}${selected ? ' data-selected' : ''}></span>`,
        iconSize: [0, 0],
      }),
      keyboard: true,
      title: displayName(cam),
      alt: displayName(cam),
      zIndexOffset: selected ? 1000 : 0,
      riseOnHover: true,
    });
    marker.on('click', () => this.on.select(cam));
    return marker;
  }
}
