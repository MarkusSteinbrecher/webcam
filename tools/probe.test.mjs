// Tests for the pure parts of tools/probe.mjs. Run: node --test tools/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyError,
  classifyResponse,
  errorLabel,
  formatHealth,
  hostOf,
  looksLikeImage,
  looksLikeM3u8,
  mergeHealth,
  runPool,
  sample,
} from './probe.mjs';

const bytes = (...b) => new Uint8Array(b);
const text = (s) => new TextEncoder().encode(s);
const JPEG = bytes(0xff, 0xd8, 0xff, 0xe0, 0, 0x10);

test('image: 2xx with an image type is ok', () => {
  assert.equal(classifyResponse('image', { status: 200, contentType: 'image/jpeg', head: JPEG }).status, 'ok');
  assert.equal(classifyResponse('image', { status: 200, contentType: 'IMAGE/PNG; charset=binary', head: JPEG }).status, 'ok');
});

test('image: MJPEG stream is ok', () => {
  const r = classifyResponse('image', { status: 200, contentType: 'multipart/x-mixed-replace; boundary=x', head: text('--x') });
  assert.equal(r.status, 'ok');
});

test('image: image bytes under a wrong type are ok, HTML is dead', () => {
  assert.equal(classifyResponse('image', { status: 200, contentType: 'application/octet-stream', head: JPEG }).status, 'ok');
  const html = classifyResponse('image', { status: 200, contentType: 'text/html; charset=utf-8', head: text('<!doctype html>') });
  assert.deepEqual(html, { status: 'dead', detail: 'not an image: text/html' });
});

test('image: empty body is dead, 404 is dead', () => {
  assert.equal(classifyResponse('image', { status: 200, contentType: 'image/jpeg', head: bytes() }).status, 'dead');
  assert.deepEqual(classifyResponse('image', { status: 404, contentType: 'text/html' }), { status: 'dead', detail: 'http 404' });
});

test('bot walls are unknown for every kind', () => {
  for (const kind of ['image', 'hls', 'page', 'iframe'])
    for (const status of [401, 403, 429]) assert.equal(classifyResponse(kind, { status }).status, 'unknown', `${kind} ${status}`);
  assert.equal(classifyResponse('page', { status: 503, cfMitigated: 'challenge' }).status, 'unknown');
  assert.equal(classifyResponse('page', { status: 503 }).status, 'dead');
});

test('hls: needs #EXTM3U', () => {
  assert.equal(classifyResponse('hls', { status: 200, contentType: 'application/vnd.apple.mpegurl', head: text('#EXTM3U\n#EXT-X-VERSION:3') }).status, 'ok');
  assert.equal(classifyResponse('hls', { status: 200, contentType: 'text/plain', head: text('\uFEFF  #EXTM3U\n') }).status, 'ok');
  assert.equal(classifyResponse('hls', { status: 200, contentType: 'text/html', head: text('<html>') }).status, 'dead');
  assert.equal(classifyResponse('hls', { status: 500 }).status, 'dead');
});

test('page: anything below 400 is ok', () => {
  assert.equal(classifyResponse('page', { status: 200 }).status, 'ok');
  assert.equal(classifyResponse('page', { status: 304 }).status, 'ok');
  assert.equal(classifyResponse('iframe', { status: 410 }).status, 'dead');
  assert.equal(classifyResponse('page', { status: 500 }).status, 'dead');
});

test('youtube is skipped as unknown', () => {
  assert.deepEqual(classifyResponse('youtube', { status: 200 }), { status: 'unknown', detail: 'skipped' });
});

test('magic bytes', () => {
  assert.ok(looksLikeImage(JPEG));
  assert.ok(looksLikeImage(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d)));
  assert.ok(looksLikeImage(text('GIF89a')));
  assert.ok(looksLikeImage(text('RIFF\0\0\0\0WEBPVP8 ')));
  assert.ok(!looksLikeImage(text('RIFF\0\0\0\0WAVE')));
  assert.ok(!looksLikeImage(text('<htm')));
  assert.ok(!looksLikeImage(bytes()));
  assert.ok(looksLikeM3u8(text('#EXTM3U')));
  assert.ok(!looksLikeM3u8(text('#EXT')));
});

test('network errors get short labels', () => {
  const fetchFailed = (code) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('x'), { code }) });
  assert.equal(errorLabel(new DOMException('probe timeout', 'TimeoutError')), 'timeout');
  assert.equal(errorLabel(fetchFailed('ENOTFOUND')), 'dns');
  assert.equal(errorLabel(fetchFailed('ECONNREFUSED')), 'refused');
  assert.equal(errorLabel(fetchFailed('UND_ERR_CONNECT_TIMEOUT')), 'timeout');
  assert.equal(errorLabel(fetchFailed('CERT_HAS_EXPIRED')), 'tls CERT_HAS_EXPIRED');
  assert.equal(errorLabel(fetchFailed('ERR_TLS_CERT_ALTNAME_INVALID')), 'tls ERR_TLS_CERT_ALTNAME_INVALID');
  assert.equal(classifyError(fetchFailed('CERT_HAS_EXPIRED')).status, 'dead');
  assert.equal(classifyError(fetchFailed('UNABLE_TO_VERIFY_LEAF_SIGNATURE')).status, 'unknown');
  assert.equal(classifyError(fetchFailed('ENOTFOUND')).status, 'dead');
});

test('hostOf keeps the port and rejects relative or non-http URLs', () => {
  assert.equal(hostOf('https://Video.Example.gov:1935/live/a.m3u8'), 'video.example.gov:1935');
  assert.equal(hostOf('/images/icon.svg'), null);
  assert.equal(hostOf('rtsp://cam.example/1'), null);
});

test('mergeHealth: failure increments, success removes, unknown keeps', () => {
  const prev = { checked: 'x', cams: { a: { fails: 2, last: 'timeout' }, b: { fails: 1, last: 'http 404' }, c: { fails: 4, last: 'dns' } } };
  const results = new Map([
    ['a', { status: 'dead', detail: 'http 500' }],
    ['b', { status: 'ok', detail: 'image/jpeg' }],
    ['c', { status: 'unknown', detail: 'http 403' }],
    ['d', { status: 'dead', detail: 'refused' }],
    ['e', { status: 'ok', detail: 'm3u8' }],
  ]);
  const next = mergeHealth(prev, results, { checked: '2026-12-19T00:00:00.000Z' });
  assert.deepEqual(next, {
    checked: '2026-12-19T00:00:00.000Z',
    cams: { a: { fails: 3, last: 'http 500' }, c: { fails: 4, last: 'dns' }, d: { fails: 1, last: 'refused' } },
  });
});

test('mergeHealth: unprobed cameras keep their entry; unknown ids are pruned', () => {
  const prev = { cams: { keep: { fails: 1, last: 'dns' }, gone: { fails: 2, last: 'dns' } } };
  const next = mergeHealth(prev, new Map(), { known: new Set(['keep', 'other']), checked: 't' });
  assert.deepEqual(next.cams, { keep: { fails: 1, last: 'dns' } });
  // Without a known set nothing is pruned.
  assert.deepEqual(Object.keys(mergeHealth(prev, new Map(), { checked: 't' }).cams), ['gone', 'keep']);
});

test('mergeHealth: two runs in a row count consecutive failures', () => {
  const dead = new Map([['x', { status: 'dead', detail: 'timeout' }]]);
  const one = mergeHealth(null, dead, { checked: '1' });
  const two = mergeHealth(one, dead, { checked: '2' });
  assert.equal(two.cams.x.fails, 2);
  const three = mergeHealth(two, new Map([['x', { status: 'ok', detail: '' }]]), { checked: '3' });
  assert.deepEqual(three.cams, {});
});

test('formatHealth is valid JSON with sorted ids, one per line', () => {
  const doc = mergeHealth(null, new Map([['b', { status: 'dead', detail: 'dns' }], ['a', { status: 'dead', detail: 'http 404' }]]), { checked: 't' });
  const out = formatHealth(doc);
  assert.deepEqual(JSON.parse(out), doc);
  assert.deepEqual(Object.keys(JSON.parse(out).cams), ['a', 'b']);
  assert.equal(out.trimEnd().split('\n').length, 7);
  assert.deepEqual(JSON.parse(formatHealth({ checked: null, cams: {} })), { checked: null, cams: {} });
});

test('sample returns n distinct items', () => {
  const s = sample([1, 2, 3, 4, 5], 3);
  assert.equal(s.length, 3);
  assert.equal(new Set(s).size, 3);
});

test('runPool respects the global and per-host limits', async () => {
  const items = [...Array(30)].map((_, i) => ({ i, host: i % 3 === 0 ? 'big' : `h${i}` }));
  let active = 0;
  let maxActive = 0;
  const perHost = {};
  let maxPerHost = 0;
  const seen = [];
  const left = await runPool(
    items,
    async (it) => {
      active++;
      perHost[it.host] = (perHost[it.host] || 0) + 1;
      maxActive = Math.max(maxActive, active);
      maxPerHost = Math.max(maxPerHost, perHost.big || 0);
      await new Promise((r) => setTimeout(r, 5));
      perHost[it.host]--;
      active--;
      seen.push(it.i);
    },
    { concurrency: 4, perHost: 2, hostDelayMs: 1, keyOf: (it) => it.host },
  );
  assert.equal(left, 0);
  assert.equal(seen.length, 30);
  assert.ok(maxActive <= 4, `max active ${maxActive}`);
  assert.ok(maxPerHost <= 2, `max per host ${maxPerHost}`);
});

test('runPool stops starting work after the deadline', async () => {
  const items = [...Array(20)].map((_, i) => ({ i }));
  let ran = 0;
  const left = await runPool(
    items,
    async () => {
      ran++;
      await new Promise((r) => setTimeout(r, 20));
    },
    { concurrency: 1, perHost: 1, hostDelayMs: 0, keyOf: () => 'h', deadline: Date.now() + 30 },
  );
  assert.ok(ran >= 1 && ran < 20, `ran ${ran}`);
  assert.equal(ran + left, 20);
});
