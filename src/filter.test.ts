import { describe, expect, it } from 'vitest';
import { applyFilter, DEFAULT_CATEGORIES, defaultFilter, indexCams, tally, UNKNOWN_COUNTRY } from './filter';
import type { Cam } from './types';

function cam(id: string, extra: Partial<Cam> = {}): Cam {
  return {
    id,
    name: null,
    lat: 0,
    lon: 0,
    kind: 'image',
    url: `https://example.org/${id}.jpg`,
    source: 'osm',
    category: 'scenic',
    ...extra,
  };
}

const cams = [
  cam('a', { name: 'Helsinki harbour', country: 'FI', category: 'harbour' }),
  cam('b', { name: 'Ring road', country: 'FI', category: 'traffic' }),
  cam('c', { name: 'Zermatt', country: 'CH', category: 'mountain' }),
  cam('d', { name: null, place: 'Grömitz', category: 'beach' }),
  cam('e', { name: 'Odd one', category: 'volcano' }),
];
const items = indexCams(cams);
const ids = (list: Cam[]) => list.map((c) => c.id);

describe('applyFilter', () => {
  it('hides traffic by default', () => {
    expect(DEFAULT_CATEGORIES.has('traffic')).toBe(false);
    expect(ids(applyFilter(items, defaultFilter()))).toEqual(['a', 'c', 'd', 'e']);
  });

  it('shows traffic when switched on', () => {
    const state = { ...defaultFilter(), categories: new Set(['traffic']) };
    expect(ids(applyFilter(items, state))).toEqual(['b']);
  });

  it('counts unknown categories as scenic', () => {
    const state = { ...defaultFilter(), categories: new Set(['scenic']) };
    expect(ids(applyFilter(items, state))).toEqual(['e']);
  });

  it('filters by country, including "not known"', () => {
    expect(ids(applyFilter(items, { ...defaultFilter(), country: 'FI' }))).toEqual(['a']);
    expect(ids(applyFilter(items, { ...defaultFilter(), country: UNKNOWN_COUNTRY }))).toEqual(['d', 'e']);
  });

  it('matches every word of the query, ignoring accents and case', () => {
    expect(ids(applyFilter(items, { ...defaultFilter(), query: 'gromitz' }))).toEqual(['d']);
    expect(ids(applyFilter(items, { ...defaultFilter(), query: 'HARBOUR helsinki' }))).toEqual(['a']);
    expect(ids(applyFilter(items, { ...defaultFilter(), query: 'switzerland' }))).toEqual(['c']);
    expect(ids(applyFilter(items, { ...defaultFilter(), query: 'helsinki zermatt' }))).toEqual([]);
  });

  it('keeps only favourites when asked', () => {
    const state = { ...defaultFilter(), favouritesOnly: true };
    expect(ids(applyFilter(items, state, new Set(['c', 'b'])))).toEqual(['c']);
  });
});

describe('tally', () => {
  it('counts per category and country', () => {
    const t = tally(cams);
    expect(t.categories.get('scenic')).toBe(1);
    expect(t.countries.get('FI')).toBe(2);
    expect(t.countries.get(UNKNOWN_COUNTRY)).toBe(2);
  });
});
