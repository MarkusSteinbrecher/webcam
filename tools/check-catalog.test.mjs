// Tests for tools/check-catalog.mjs. Run: node --test "tools/**/*.test.mjs"
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCatalog, expectedSources } from './check-catalog.mjs';

const cam = (i, source = 'osm', extra = {}) => ({ id: `${source}-${i}`, lat: 1, lon: 2, kind: 'image', url: `https://x.example/${i}.jpg`, source, ...extra });
const catalogue = (counts) => {
  const cams = Object.entries(counts).flatMap(([s, n]) => [...Array(n)].map((_, i) => cam(i, s)));
  return { count: cams.length, cams };
};

test('expected sources come from harvest:<source> scripts', () => {
  assert.deepEqual(expectedSources({ scripts: { harvest: 'x', 'harvest:osm': 'x', 'harvest:nps': 'x', catalog: 'y' } }), ['osm', 'nps']);
});

test('a full catalogue passes', () => {
  const r = checkCatalog(catalogue({ osm: 8, nps: 4 }), { min: 10, expect: ['osm', 'nps'] });
  assert.deepEqual(r.errors, []);
});

test('too few cameras fails', () => {
  const r = checkCatalog(catalogue({ osm: 5 }), { min: 10 });
  assert.match(r.errors.join(), /only 5 cameras/);
});

test('a missing expected source fails', () => {
  const r = checkCatalog(catalogue({ osm: 20 }), { min: 10, expect: ['osm', 'nps'] });
  assert.match(r.errors.join(), /"nps" is missing/);
});

test('a source that shrank or vanished since the previous catalogue fails', () => {
  const previous = catalogue({ osm: 20, nps: 10, wd: 4 });
  const r = checkCatalog(catalogue({ osm: 20, nps: 3 }), { min: 10, previous });
  assert.match(r.errors.join('\n'), /"nps" fell from 10 to 3/);
  assert.match(r.errors.join('\n'), /"wd" had 4 cameras/);
  assert.deepEqual(checkCatalog(catalogue({ osm: 19, nps: 6, wd: 4 }), { min: 10, previous }).errors, []);
});

test('duplicate ids and broken records fail; relative URLs only warn', () => {
  const doc = catalogue({ osm: 12 });
  doc.cams.push(cam(0, 'osm'), cam(99, 'osm', { kind: 'video' }), cam(100, 'osm', { url: '/icon.svg' }));
  doc.count = doc.cams.length;
  const r = checkCatalog(doc, { min: 10 });
  assert.match(r.errors.join('\n'), /1 duplicate ids/);
  assert.match(r.errors.join('\n'), /1 cameras miss/);
  assert.match(r.warnings.join('\n'), /1 cameras have a URL/);
});

test('a count that disagrees with the list fails', () => {
  const doc = catalogue({ osm: 12 });
  doc.count = 99;
  assert.match(checkCatalog(doc, { min: 10 }).errors.join(), /count says 99/);
});
