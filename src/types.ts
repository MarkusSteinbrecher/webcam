/** One camera in public/cams.json. Schema: docs/catalogue-schema.md. */
export type Kind = 'image' | 'hls' | 'youtube' | 'iframe' | 'page';

export const CATEGORIES = [
  'scenic',
  'beach',
  'mountain',
  'city',
  'harbour',
  'airport',
  'wildlife',
  'weather',
  'traffic',
] as const;
export type Category = (typeof CATEGORIES)[number];

export interface Cam {
  id: string;
  name: string | null;
  lat: number;
  lon: number;
  kind: Kind;
  url: string;
  source: string;
  category: string;
  country?: string | null;
  region?: string | null;
  place?: string | null;
  refresh?: number;
  thumbnail?: string;
  homepage?: string;
  description?: string;
  group?: string;
  osm?: string;
  wikidata?: string;
  streaming?: boolean;
}

export interface SourceInfo {
  licence: string;
  attribution: string;
  attributionUrl: string;
  harvested?: string;
  count?: number;
}

/** Data used to enrich the catalogue (place names, borders), credited in About. */
export interface Credit {
  name: string;
  use?: string;
  licence: string;
  attribution: string;
  attributionUrl: string;
}

export interface Catalogue {
  built: string;
  count: number;
  sources: Record<string, SourceInfo>;
  credits?: Credit[];
  cams: Cam[];
}
