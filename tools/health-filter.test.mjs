// node --test tools/*.test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { dropDead, loadHealth } from './health-filter.mjs';

const cams = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
const health = {
  checked: '2026-12-19T00:00:00Z',
  cams: { a: { fails: 0, last: '200' }, b: { fails: 2, last: 'timeout' }, c: { fails: 3, last: '404' } },
};

describe('dropDead', () => {
  it('drops cameras with fails >= 3 and keeps unprobed ones', () => {
    const { kept, dropped } = dropDead(cams, health);
    assert.deepEqual(kept.map((c) => c.id), ['a', 'b', 'd']);
    assert.deepEqual(dropped.map((c) => c.id), ['c']);
  });
  it('takes another threshold', () => {
    assert.deepEqual(dropDead(cams, health, 2).dropped.map((c) => c.id), ['b', 'c']);
  });
  it('keeps everything without health data', () => {
    assert.equal(dropDead(cams, null).kept.length, 4);
    assert.equal(dropDead(cams, {}).kept.length, 4);
  });
});

describe('loadHealth', () => {
  it('returns null when the file is missing and parses it when present', () => {
    const dir = mkdtempSync(join(tmpdir(), 'health-'));
    assert.equal(loadHealth(join(dir, 'missing.json')), null);
    const file = join(dir, 'health.json');
    writeFileSync(file, JSON.stringify(health));
    assert.deepEqual(loadHealth(file), health);
  });
});
