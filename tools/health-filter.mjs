// Drop cameras the health probe (tools/probe.mjs) has seen fail repeatedly.
//
// data/health.json, written by the probe:
//   { "checked": "<ISO date>", "cams": { "<id>": { "fails": <consecutive failed runs>, "last": "<status or error>" } } }
// A camera is dropped when fails >= MAX_FAILS. Cameras missing from the file
// are kept (not probed yet). No file means no filtering.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ROOT } from './harvest/lib.mjs';

export const HEALTH_FILE = resolve(ROOT, 'data/health.json');
export const MAX_FAILS = 3;

/** Read data/health.json; null when it does not exist. */
export function loadHealth(file = HEALTH_FILE) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') return null;
    throw e;
  }
}

/** Split cams into `{ kept, dropped }` by the health record. */
export function dropDead(cams, health, maxFails = MAX_FAILS) {
  if (!health?.cams) return { kept: cams, dropped: [] };
  const kept = [];
  const dropped = [];
  for (const c of cams) ((health.cams[c.id]?.fails ?? 0) >= maxFails ? dropped : kept).push(c);
  return { kept, dropped };
}
