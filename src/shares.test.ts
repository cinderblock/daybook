import { beforeEach, expect, test } from 'bun:test';

import { Evidence, answerGap, publishDay } from './days.ts';
import { type Db, openDb, schema } from './db/index.ts';
import { readMeals, removeMeal, saveMeal } from './meals.ts';
import { type SharedDay, createShare, openShare, readShared, readShares, removeShare } from './shares.ts';
import { addDays } from './time.ts';
import { saveWorkout } from './workouts.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const NOW = Date.parse(`${DAY}T20:00:00-08:00`);
const DAYS = 24 * 3_600_000;
const iso = (hhmm: string) => `${DAY}T${hhmm}:00-08:00`;

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});
const make = (restaurants = false) => createShare(db, { name: 'Coach', restaurants }, NOW);
const eat = (name: string, items: string[] = [], day = DAY) =>
  saveMeal(
    db,
    day,
    { id: '', time: '12:10', name, items: items.map(i => ({ name: i, calories: 300 })), calories: 600 },
    TZ,
  );
const names = (days: SharedDay[]) => days.flatMap(d => d.meals.map(m => m.name));

test('a link works until it ends or is turned off, and only its hash is kept', () => {
  const { id, code } = make();
  expect(code).toMatch(/^bfv_[\w-]{43}$/);
  expect(JSON.stringify(db.select().from(schema.share).all())).not.toContain(code);
  expect(readShares(db, NOW)).toMatchObject([{ id, name: 'Coach', restaurants: false, opened: null }]);

  expect(openShare(db, `${code}x`, NOW)).toBeNull();
  expect(openShare(db, '', NOW)).toBeNull();
  expect(readShares(db, NOW)[0]!.opened).toBeNull();
  expect(openShare(db, code, NOW + 89 * DAYS)?.id).toBe(id);
  expect(readShares(db, NOW)[0]!.opened).toBe(NOW + 89 * DAYS);
  expect(openShare(db, code, NOW + 90 * DAYS)).toBeNull();
  expect(readShares(db, NOW + 90 * DAYS)).toEqual([]);

  const other = make();
  removeShare(db, id);
  expect(openShare(db, code, NOW)).toBeNull();
  expect(openShare(db, other.code, NOW)?.id).toBe(other.id);
});

test('it shows food and workouts from the last 30 days, and nothing else', () => {
  const evidence = {
    spans: [
      { kind: 'place', start: iso('09:00'), end: iso('12:00'), label: 'Office', workplace: true },
      { kind: 'activity', start: iso('10:00'), end: iso('10:50'), label: 'prompts', job: 'Acme:Widget' },
    ],
    lines: [{ job: 'Acme:Widget', hours: 1, note: 'Assembly' }],
  };
  publishDay(db, DAY, Evidence.parse(evidence), TZ);
  answerGap(db, DAY, {
    start: Date.parse(iso('09:00')),
    end: Date.parse(iso('10:00')),
    job: '',
    hours: 0,
    note: 'Nap',
  });
  saveWorkout(db, DAY, { id: '', what: 'Rowing', start: '07:00', end: '07:45' }, NOW, TZ);
  eat('Oatmeal');
  eat('Removed');
  removeMeal(db, DAY, readMeals(db, DAY, TZ).find(m => m.name === 'Removed')!.id);
  eat('First day', [], addDays(DAY, -29));
  eat('Too old', [], addDays(DAY, -30));

  expect(readShared(db, { restaurants: true }, NOW, TZ)).toEqual([
    {
      date: DAY,
      meals: [{ time: '12:10 PM', name: 'Oatmeal', items: [], calories: 600 }],
      workouts: [{ time: '7:00–7:45 AM', length: '45 min', what: 'Rowing' }],
    },
    {
      date: addDays(DAY, -29),
      meals: [{ time: '12:10 PM', name: 'First day', items: [], calories: 600 }],
      workouts: [],
    },
  ]);
});

test('restaurant names show only when asked for', () => {
  const meals = [
    { key: 'a', at: iso('08:00'), name: 'Example Grill', items: [{ name: 'Rice bowl' }] },
    { key: 'b', at: iso('10:00'), name: 'Example Cafe' },
  ];
  publishDay(db, DAY, Evidence.parse({ spans: [], lines: [], meals }), TZ);
  // The usual one, tapped again: nothing says it came from a receipt.
  eat('example cafe');
  eat('Oatmeal');
  eat('Example Diner', ['Pancakes', 'Eggs']);

  const hidden = readShared(db, { restaurants: false }, NOW, TZ);
  expect(JSON.stringify(hidden)).not.toMatch(/example/i);
  expect(names(hidden)).toEqual([null, null, null, 'Oatmeal', null]);
  expect(hidden[0]!.meals.map(m => m.items)).toEqual([['Rice bowl'], [], [], [], ['Pancakes', 'Eggs']]);
  expect(names(readShared(db, { restaurants: true }, NOW, TZ))).toContain('Example Grill');
});
