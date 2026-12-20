import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dropSharedThumbnails, hostRule, looksLikeLogo, ogImage, resolveCam } from './resolve.mjs';

test('hostRule rewrites known hosts and leaves others alone', () => {
  assert.deepEqual(hostRule('https://www.foto-webcam.eu/webcam/schareben/'), {
    kind: 'image',
    url: 'https://www.foto-webcam.eu/webcam/schareben/current/1200.jpg',
    refresh: 600,
  });
  assert.equal(
    hostRule('https://cwwp2.dot.ca.gov/vm/loc/d4/tve86us101ignacioblvd.htm').url,
    'https://cwwp2.dot.ca.gov/data/d4/cctv/image/tve86us101ignacioblvd/tve86us101ignacioblvd.jpg',
  );
  assert.deepEqual(hostRule('http://webtv.feratel.com/webtv/?design=v3&cam=3115&getLatest=1'), {
    kind: 'iframe',
    url: 'https://webtv.feratel.com/webtv/?cam=3115',
  });
  assert.deepEqual(hostRule('https://meteoschweiz.roundshot.com/zuerich-fluntern/#/'), {
    kind: 'iframe',
    url: 'https://meteoschweiz.roundshot.com/zuerich-fluntern/',
  });
  assert.equal(hostRule('https://www.foto-webcam.eu/'), null);
  assert.equal(hostRule('https://example.org/webcam/x/'), null);
  assert.equal(hostRule('not a url'), null);
});

test('ogImage reads the tag, resolves it and insists on https', () => {
  const html = '<head><meta property="og:image" content="/img/current.jpg?a=1&amp;b=2"></head>';
  assert.equal(ogImage(html, 'https://cam.example/x/'), 'https://cam.example/img/current.jpg?a=1&b=2');
  assert.equal(ogImage('<meta content="https://a.example/v.jpg" name="twitter:image">', 'https://a.example/'), 'https://a.example/v.jpg');
  assert.equal(ogImage('<meta property="og:image" content="http://a.example/v.jpg">', 'http://a.example/'), null);
  assert.equal(ogImage('<meta property="og:title" content="x">', 'https://a.example/'), null);
});

test('looksLikeLogo catches share pictures', () => {
  assert.ok(looksLikeLogo('https://verkehrsinfo-bw.de/og-image.jpg'));
  assert.ok(looksLikeLogo('https://a.example/assets/logo.png'));
  assert.ok(!looksLikeLogo('https://terra-hd.com/hochwald/img/current/1200.jpg'));
});

test('dropSharedThumbnails removes a picture used by many cameras', () => {
  const found = {
    a: { thumbnail: 'https://x/site.jpg' },
    b: { thumbnail: 'https://x/site.jpg' },
    c: { thumbnail: 'https://x/site.jpg' },
    d: { thumbnail: 'https://x/own.jpg' },
  };
  dropSharedThumbnails(found);
  assert.equal(found.a.thumbnail, undefined);
  assert.equal(found.d.thumbnail, 'https://x/own.jpg');
});

test('resolveCam applies rules, then stored results for the same URL only', () => {
  const page = { id: 'osm-n1', kind: 'page', url: 'https://traffic.example/camera?id=1' };
  const resolved = { cams: { 'osm-n1': { from: page.url, kind: 'image' }, 'osm-n2': { from: 'https://old.example/', kind: 'image' } } };
  assert.deepEqual(resolveCam(page, resolved), { ...page, kind: 'image', homepage: page.url });
  const moved = { id: 'osm-n2', kind: 'page', url: 'https://new.example/' };
  assert.equal(resolveCam(moved, resolved), moved);
  const thumb = { id: 'osm-n3', kind: 'page', url: 'https://p.example/' };
  assert.equal(resolveCam(thumb, { cams: { 'osm-n3': { from: thumb.url, thumbnail: 'https://p.example/v.jpg' } } }).thumbnail, 'https://p.example/v.jpg');
  const fw = resolveCam({ id: 'osm-n4', kind: 'page', url: 'https://www.foto-webcam.eu/webcam/x/' }, null);
  assert.equal(fw.kind, 'image');
  assert.equal(fw.homepage, 'https://www.foto-webcam.eu/webcam/x/');
  const img = { id: 'fi-1', kind: 'image', url: 'https://www.foto-webcam.eu/webcam/x/' };
  assert.equal(resolveCam(img, resolved), img);
});
