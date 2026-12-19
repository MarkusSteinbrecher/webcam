import { describe, expect, it } from 'vitest';
import { displayName, fold, hostOf, locationLine, normaliseCatalogue, searchText } from './catalog';
import type { Cam, Catalogue } from './types';

const base: Cam = {
  id: 'x-1',
  name: null,
  lat: 0,
  lon: 0,
  kind: 'image',
  url: 'https://www.example.org/cam.jpg',
  source: 'osm',
  category: 'scenic',
};

describe('displayName', () => {
  it('uses the name when there is one', () => {
    expect(displayName({ ...base, name: 'Brocken Webcam' })).toBe('Brocken Webcam');
  });

  it('falls back to the place, then the host name, then "Webcam"', () => {
    expect(displayName({ ...base, place: 'Mobile' })).toBe('Mobile');
    expect(displayName(base)).toBe('example.org');
    expect(displayName({ ...base, url: 'not a url' })).toBe('Webcam');
  });

  it('treats a name that is a URL as missing', () => {
    const cam = { ...base, name: 'https://livecam.stream24.net/x/playlist.m3u8', url: 'https://livecam.stream24.net/x/playlist.m3u8' };
    expect(displayName(cam)).toBe('livecam.stream24.net');
    expect(displayName({ ...cam, place: 'Grömitz' })).toBe('Grömitz');
  });

  it('ignores blank names and places', () => {
    expect(displayName({ ...base, name: '  ', place: ' ' })).toBe('example.org');
  });
});

describe('hostOf', () => {
  it('strips www. and returns null for junk', () => {
    expect(hostOf('https://www.nps.gov/a')).toBe('nps.gov');
    expect(hostOf('nope')).toBeNull();
    expect(hostOf(null)).toBeNull();
  });
});

describe('locationLine', () => {
  it('joins place, region and country name without repeats', () => {
    const cam = { ...base, name: 'I-10', place: 'Mobile', region: 'Alabama', country: 'US' };
    expect(locationLine(cam)).toBe('Mobile, Alabama, United States');
  });

  it('leaves out the part the name already shows', () => {
    const cam = { ...base, place: 'Mobile', region: 'Mobile', country: null };
    expect(locationLine(cam)).toBe('');
  });
});

describe('search text', () => {
  it('folds accents and case', () => {
    expect(fold('Grömitz ÉTÉ')).toBe('gromitz ete');
    const text = searchText({ ...base, name: 'Hawaiʻi Volcanoes', country: 'FI' });
    expect(text).toContain('hawai');
    expect(text).toContain('finland');
  });
});

describe('normaliseCatalogue', () => {
  it('repairs thumbnails with a doubled host', () => {
    const cat: Catalogue = {
      built: '',
      count: 1,
      sources: {},
      cams: [{ ...base, thumbnail: 'https://www.nps.govhttps://www.nps.gov/common/x.jpg' }],
    };
    expect(normaliseCatalogue(cat).cams[0].thumbnail).toBe('https://www.nps.gov/common/x.jpg');
  });
});
