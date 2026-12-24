import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MAX_STILL, Stills } from './stills.ts';

const NOW = Date.UTC(2026, 0, 13, 20);
const HOUR = 3_600_000;
const jpeg = Uint8Array.of(0xff, 0xd8, 0xff, 0xd9);

let dir: string;
let stills: Stills;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'daybook-stills-'));
  stills = new Stills(join(dir, 'stills'));
});
afterEach(() => rmSync(dir, { recursive: true }));

test('a still can be found by its time, and is the same picture', async () => {
  expect(await stills.between(0, NOW, NOW)).toEqual([]);
  expect(await stills.save(NOW - HOUR, jpeg, NOW)).toBeNull();
  expect(await stills.save(NOW - 3 * HOUR, jpeg, NOW)).toBeNull();
  expect(await stills.between(NOW - 4 * HOUR, NOW, NOW)).toEqual([NOW - 3 * HOUR, NOW - HOUR]);
  expect(await stills.between(NOW - 2 * HOUR, NOW - HOUR, NOW)).toEqual([]);
  expect(await stills.read(NOW - HOUR, NOW)).toEqual(jpeg);
  expect(await stills.read(NOW - 2 * HOUR, NOW)).toBeNull();
});

test('after four days a still is hidden, then its file is gone', async () => {
  await stills.save(NOW - HOUR, jpeg, NOW);
  await stills.save(NOW, jpeg, NOW);
  const later = NOW + 96 * HOUR - 1;
  expect(await stills.read(NOW - HOUR, later)).toBeNull();
  expect(await stills.between(0, later, later)).toEqual([NOW]);
  await stills.removeOld(later);
  expect(readdirSync(join(dir, 'stills'))).toEqual([`${NOW}.jpg`]);
});

test('only a small, recent JPEG is taken in', async () => {
  expect(await stills.save(NOW + 1, jpeg, NOW)).toContain('still to come');
  expect(await stills.save(NOW - 96 * HOUR, jpeg, NOW)).toContain('older');
  expect(await stills.save(NOW, new TextEncoder().encode('<svg/>'), NOW)).toContain('not a JPEG');
  expect(await stills.save(NOW, new Uint8Array(MAX_STILL + 1), NOW)).toContain('1 MB');
  expect(await stills.between(0, NOW + 1, NOW)).toEqual([]);
});
