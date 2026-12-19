// Shared helpers for the harvesters. No dependencies; Node >= 20.
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
export const RAW_DIR = resolve(ROOT, 'data/raw');

// Identifies the harvester to the services it calls. Override with
// HARVEST_USER_AGENT if a source asks for contact details.
export const USER_AGENT = process.env.HARVEST_USER_AGENT || 'webcam-catalogue-harvester/0.1';

export async function fetchJson(url, { headers = {}, method = 'GET', body, timeoutMs = 120_000 } = {}) {
  const res = await fetch(url, {
    method,
    body,
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

/** Guess how a URL can be shown: a still image, a stream, or only a page to link to. */
export function kindOf(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const path = u.pathname.toLowerCase();
  if (/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return 'youtube';
  if (path.endsWith('.m3u8')) return 'hls';
  if (/\.(jpe?g|png|webp|gif)$/.test(path)) return 'image';
  return 'page';
}

const round = (n) => Math.round(n * 1e5) / 1e5;

/** Build one normalised camera record; returns null when it is unusable. */
export function cam({ id, name, lat, lon, url, kind, ...rest }) {
  lat = Number(lat);
  lon = Number(lon);
  if (!id || !url || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat === 0 && lon === 0) return null;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const guessed = kindOf(url); // null when the URL is relative or not http(s)
  if (!guessed) return null;
  kind = kind || guessed;
  const out = { id, name: name?.trim() || null, lat: round(lat), lon: round(lon), kind, url };
  for (const [k, v] of Object.entries(rest)) if (v !== undefined && v !== null && v !== '') out[k] = v;
  return out;
}

/** Write data/raw/<source>.json with a small header describing the source. */
export async function writeRaw(source, meta, cams) {
  cams = cams.filter(Boolean);
  await mkdir(RAW_DIR, { recursive: true });
  const file = resolve(RAW_DIR, `${source}.json`);
  const doc = { source, ...meta, harvested: new Date().toISOString(), count: cams.length, cams };
  await writeFile(file, JSON.stringify(doc, null, 1) + '\n');
  console.log(`${source}: ${cams.length} cams -> data/raw/${source}.json`);
}
