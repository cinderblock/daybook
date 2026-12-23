import { afterEach, beforeEach, expect, test } from 'bun:test';

import { Claude } from './assistant/claude.ts';
import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb } from './db/index.ts';
import { MealForm, readMeals, removeMeal, saveMeal, usualMeals } from './meals.ts';
import { FakeClaude } from './testing/fake-claude.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const NOW = Date.parse(`${DAY}T20:00:00-08:00`);

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

const eat = (name: string, calories: number | null, time = '12:30', workDate = DAY, id = '') =>
  saveMeal(db, workDate, MealForm.parse({ id, time, name, items: [], calories }), TZ);
const receipt = (key: string, at = `${DAY}T12:10:00-08:00`) => ({
  key,
  at,
  name: 'Example Grill',
  items: [{ name: 'Burger' }, { name: 'Fries', calories: 400 }],
});
const publish = (...meals: unknown[]) => publishDay(db, DAY, Evidence.parse({ spans: [], lines: [], meals }), TZ);
const names = () => readMeals(db, DAY, TZ).map(m => m.name);

test('a meal is saved, changed, and removed', () => {
  eat('Toast', 200, '08:15');
  eat('Late snack', null, '01:00');
  const [toast, snack] = readMeals(db, DAY, TZ);
  expect(toast).toMatchObject({ name: 'Toast', calories: 200, time: '08:15' });
  expect(snack!.at).toBe(Date.parse('2026-01-14T01:00:00-08:00'));
  eat('Toast and jam', 260, '08:30', DAY, toast!.id);
  removeMeal(db, DAY, snack!.id);
  expect(readMeals(db, DAY, TZ)).toMatchObject([{ id: toast!.id, name: 'Toast and jam', calories: 260 }]);
  expect(() => eat('Gone', 1, '08:30', DAY, snack!.id)).toThrow('was removed');
  expect(() => eat('When?', 1, '')).toThrow('Set the time');
});

test('a receipt arrives once, keeps changes, and stays removed', () => {
  publish(receipt('a'), receipt('b'));
  const [a, b] = readMeals(db, DAY, TZ);
  expect(a).toMatchObject({
    calories: null,
    items: [
      { name: 'Burger', calories: null },
      { name: 'Fries', calories: 400 },
    ],
  });
  eat('Shared lunch', 700, '12:10', DAY, a!.id);
  removeMeal(db, DAY, b!.id);
  publish(receipt('a'), receipt('b'), receipt('c'));
  expect(names().sort()).toEqual(['Example Grill', 'Shared lunch']);
  // Evidence without receipts, such as the live reports, removes nothing.
  publish();
  expect(names()).toHaveLength(2);
});

test('a receipt from another day refuses the whole delivery', () => {
  expect(() => publish(receipt('a'), receipt('b', '2026-01-14T12:00:00-08:00'))).toThrow("isn't in the work day");
  expect(readDay(db, DAY)).toBeNull();
  expect(names()).toEqual([]);
});

test('the usual is what is eaten most, as it was last time', () => {
  eat('Bagel', 300, '08:00', '2026-01-11');
  eat('bagel', 320, '08:00', '2026-01-12');
  eat('Soup', 250, '12:00', '2026-01-12');
  eat('Mystery', null);
  eat('Old favorite', 500, '12:00', '2025-06-01');
  expect(usualMeals(db, NOW).map(u => [u.name, u.calories])).toEqual([
    ['bagel', 320],
    ['Soup', 250],
  ]);
});

test('meals never reach the hours', () => {
  publish(receipt('a'));
  expect(readDay(db, DAY)!.lines).toEqual([]);
});

let fake: FakeClaude;
beforeEach(() => {
  fake = new FakeClaude();
});
afterEach(() => fake.stop());

test('words and a photo go together, and a time that makes no sense is left out', async () => {
  const claude = new Claude(fake.key, fake.url);
  const reply = { name: 'Soup', items: [{ name: 'Soup', calories: 250 }], time: '12:5', question: null };
  fake.next.push({ reply }, { reply: { ...reply, time: '12:05' } });
  expect(await claude.meal({ words: 'soup', photo: 'QUJD' })).toEqual({ ...reply, time: null });
  expect(fake.requests[0]!.content).toMatchObject([
    { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'QUJD' } },
    { type: 'text', text: 'They wrote:\nsoup' },
  ]);
  expect((await claude.meal({ words: '', photo: 'QUJD' })).time).toBe('12:05');
  expect(fake.lastText).toContain('only the photo');
});
