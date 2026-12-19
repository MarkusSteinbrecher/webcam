import type { Cam, Catalogue } from './types';

/** Host name of a URL without a leading "www.", or null when it does not parse. */
export function hostOf(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const host = new URL(url).hostname;
    return host.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}

function looksLikeUrl(text: string): boolean {
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(text) || /^www\./i.test(text);
}

/**
 * The name to show for a camera. Harvesters may leave `name` null or put the
 * stream URL in it; then fall back to the place, the host name of the URL,
 * and finally "Webcam".
 */
export function displayName(cam: Pick<Cam, 'name' | 'place' | 'url'>): string {
  const name = cam.name?.trim();
  if (name && !looksLikeUrl(name)) return name;
  const place = cam.place?.trim();
  if (place) return place;
  return hostOf(cam.url) ?? hostOf(name) ?? 'Webcam';
}

let regionNames: Intl.DisplayNames | null | undefined;

/** English country name for an ISO 3166-1 alpha-2 code; the code itself if unknown. */
export function countryName(code: string | null | undefined): string | null {
  if (!code) return null;
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
    } catch {
      regionNames = null;
    }
  }
  try {
    return regionNames?.of(code.toUpperCase()) ?? code;
  } catch {
    return code;
  }
}

/**
 * Where the camera is, as one line: place, region, country, without repeats
 * and without whatever the display name already says.
 */
export function locationLine(cam: Cam): string {
  const name = displayName(cam);
  const parts: string[] = [];
  for (const part of [cam.place, cam.region, countryName(cam.country)]) {
    const text = part?.trim();
    if (!text || text === name || parts.includes(text)) continue;
    parts.push(text);
  }
  return parts.join(', ');
}

/** Lower case, accents removed: the form both the index and the query are matched in. */
export function fold(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase();
}

/** Text a camera is found by: display name, original name, place, region, country. */
export function searchText(cam: Cam): string {
  return fold(
    [displayName(cam), cam.name, cam.place, cam.region, countryName(cam.country), cam.country]
      .filter(Boolean)
      .join(' '),
  );
}

/**
 * Repairs the catalogue in place where the data is known to be off, so the UI
 * does not have to guard every use. Today: NPS thumbnails arrive with the host
 * written twice ("https://www.nps.govhttps://www.nps.gov/…").
 */
export function normaliseCatalogue(cat: Catalogue): Catalogue {
  for (const cam of cat.cams) {
    if (cam.thumbnail) {
      const last = cam.thumbnail.lastIndexOf('http');
      if (last > 0) cam.thumbnail = cam.thumbnail.slice(last);
    }
  }
  return cat;
}

/** Load the catalogue relative to the page, so it works under a sub-path. */
export async function loadCatalogue(base: string): Promise<Catalogue> {
  const res = await fetch(`${base}cams.json`);
  if (!res.ok) throw new Error(`cams.json: HTTP ${res.status}`);
  return normaliseCatalogue((await res.json()) as Catalogue);
}
