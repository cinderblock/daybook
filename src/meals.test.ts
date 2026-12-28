import { afterEach, beforeEach, expect, test } from 'bun:test';

import { Claude } from './assistant/claude.ts';
import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb } from './db/index.ts';
import { MealForm, MealsIn, publishMeals, readMeals, removeMeal, saveMeal, usualMeals } from './meals.ts';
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

test('sending a receipt again corrects it, until it is changed or removed here', () => {
  publish(receipt('a'), receipt('b'), receipt('c'));
  const [a, b, c] = readMeals(db, DAY, TZ);
  eat('Shared lunch', 700, '12:10', DAY, b!.id);
  removeMeal(db, DAY, c!.id);
  const fixed = { name: 'Half a burger', items: [], calories: 350 };
  const again = ['a', 'b', 'c'].map(key => ({ ...receipt(key, `${DAY}T12:40:00-08:00`), ...fixed }));
  expect(publish(...again).keptMeals).toEqual(['b', 'c']);
  expect(readMeals(db, DAY, TZ)).toEqual([
    { ...b!, name: 'Shared lunch', items: [], calories: 700 },
    { ...a!, ...fixed, at: Date.parse(`${DAY}T12:40:00-08:00`), time: '12:40' },
  ]);
  expect(publish(receipt('a'))).toEqual({ keptMeals: [], duplicateMeals: [] });
  expect(readMeals(db, DAY, TZ)).toContainEqual(a!);
});

test('a meal that is already here is not added again', () => {
  eat('Tacos', 600, '12:40');
  const sent = (key: string, hhmm: string, name: string, more = {}) => ({
    key,
    at: `${DAY}T${hhmm}:00-08:00`,
    name,
    ...more,
  });
  const of = { key: null, at: `${DAY}T20:40:00.000Z`, name: 'Tacos' };
  // Close in time under any name, or the same name at any time that day.
  expect(publish(sent('a', '11:40', 'Example Taqueria'), sent('b', '18:00', 'tacos')).duplicateMeals).toEqual([
    { key: 'a', of },
    { key: 'b', of },
  ]);
  expect(names()).toEqual(['Tacos']);
  // Further apart, or known to be another meal.
  publish(sent('c', '11:39', 'Coffee'), sent('d', '12:45', 'Cake', { separate: true }));
  expect(names()).toEqual(['Coffee', 'Tacos', 'Cake']);
  // Sent together, meals are different. Sent later under a new key, one is a duplicate.
  publish(sent('e', '18:40', 'Bowl'), sent('f', '18:40', 'Lemonade'));
  expect(publish(sent('g', '18:30', 'Bowl and lemonade')).duplicateMeals).toMatchObject([{ key: 'g' }]);
  expect(publish(sent('e', '18:45', 'Big bowl')).duplicateMeals).toEqual([]);
  // One that was removed is out of the way.
  removeMeal(db, DAY, readMeals(db, DAY, TZ).find(m => m.name === 'Tacos')!.id);
  expect(publish(sent('b', '18:00', 'tacos'), sent('e', '18:45', 'Big bowl'), sent('f', '18:40', 'Lemonade'))).toEqual({
    keptMeals: [],
    duplicateMeals: [],
  });
  expect(names()).toEqual(['Coffee', 'Cake', 'tacos', 'Lemonade', 'Big bowl']);
});

test('meals can be sent alone, and the rest of the day stays', () => {
  const alone = (...meals: unknown[]) => publishMeals(db, DAY, MealsIn.parse({ meals }).meals, TZ);
  const at = { start: `${DAY}T09:00:00-08:00`, end: `${DAY}T10:00:00-08:00` };
  const spans = [{ kind: 'activity', ...at, label: 'prints', job: 'Widget' }];
  const lines = [{ job: 'Widget', hours: 1, note: 'Prints' }];
  publishDay(db, DAY, Evidence.parse({ spans, lines, warnings: ['One machine was off.'] }), TZ);
  const before = readDay(db, DAY, NOW);
  expect(alone(receipt('a'))).toEqual({ keptMeals: [], duplicateMeals: [] });
  expect(readDay(db, DAY, NOW)).toEqual(before);
  expect(names()).toEqual(['Example Grill']);
  expect(() => alone(receipt('b'), receipt('c', '2026-01-14T12:00:00-08:00'))).toThrow("isn't in the work day");
  expect(names()).toEqual(['Example Grill']);
});

test('meals sent for a day that is not here yet start it, and say so', () => {
  const alone = (at?: string) => publishMeals(db, DAY, MealsIn.parse({ meals: [receipt('a', at)] }).meals, TZ);
  expect(() => alone('2026-01-14T12:00:00-08:00')).toThrow("isn't in the work day");
  expect(readDay(db, DAY)).toBeNull();
  alone();
  expect(readDay(db, DAY)).toMatchObject({
    warnings: ['Only meals were sent for this day.'],
    timeline: null,
    lines: [],
  });
  publish();
  expect(readDay(db, DAY)!.warnings).toEqual([]);
  expect(names()).toEqual(['Example Grill']);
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
