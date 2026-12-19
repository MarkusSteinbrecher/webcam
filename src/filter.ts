import { fold, searchText } from './catalog';
import { CATEGORIES, type Cam } from './types';

/** Categories shown when the page opens: everything except traffic (ADR 0001). */
export const DEFAULT_CATEGORIES: ReadonlySet<string> = new Set(
  CATEGORIES.filter((c) => c !== 'traffic'),
);

/** Country value for cameras whose country is not known yet. */
export const UNKNOWN_COUNTRY = '?';

export interface FilterState {
  query: string;
  categories: ReadonlySet<string>;
  /** ISO code, UNKNOWN_COUNTRY, or '' for all countries. */
  country: string;
  favouritesOnly: boolean;
}

export function defaultFilter(): FilterState {
  return { query: '', categories: new Set(DEFAULT_CATEGORIES), country: '', favouritesOnly: false };
}

/** A camera with its search text computed once. */
export interface Indexed {
  cam: Cam;
  text: string;
}

export function indexCams(cams: Cam[]): Indexed[] {
  return cams.map((cam) => ({ cam, text: searchText(cam) }));
}

/** Category used for filtering: unknown categories count as scenic. */
export function categoryOf(cam: Cam): string {
  return (CATEGORIES as readonly string[]).includes(cam.category) ? cam.category : 'scenic';
}

export function countryOf(cam: Cam): string {
  return cam.country ? cam.country.toUpperCase() : UNKNOWN_COUNTRY;
}

/** Every word of the query has to appear somewhere in the camera's search text. */
export function matchesQuery(text: string, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return words.every((w) => text.includes(w));
}

export function applyFilter(
  items: Indexed[],
  state: FilterState,
  favourites: ReadonlySet<string> = new Set(),
): Cam[] {
  const words = fold(state.query).split(/\s+/).filter(Boolean);
  const out: Cam[] = [];
  for (const { cam, text } of items) {
    if (!state.categories.has(categoryOf(cam))) continue;
    if (state.country && countryOf(cam) !== state.country) continue;
    if (state.favouritesOnly && !favourites.has(cam.id)) continue;
    if (words.length && !words.every((w) => text.includes(w))) continue;
    out.push(cam);
  }
  return out;
}

/** Count per category and per country, for the labels of the filter controls. */
export function tally(cams: Cam[]): { categories: Map<string, number>; countries: Map<string, number> } {
  const categories = new Map<string, number>();
  const countries = new Map<string, number>();
  for (const cam of cams) {
    const cat = categoryOf(cam);
    categories.set(cat, (categories.get(cat) ?? 0) + 1);
    const c = countryOf(cam);
    countries.set(c, (countries.get(c) ?? 0) + 1);
  }
  return { categories, countries };
}
