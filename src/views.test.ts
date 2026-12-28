import { beforeEach, expect, test } from 'bun:test';

import { Evidence, answerGap, publishDay, readDay } from './days.ts';
import { type Db, openDb, schema } from './db/index.ts';
import { readNight, saveSleep } from './sleep.ts';
import { MINUTE, clock24 } from './time.ts';
import {
  EVERYTHING,
  LABELS,
  type Label,
  SAVED,
  formatView,
  hidesTodo,
  labelsOf,
  parseView,
  savedAs,
  showDay,
  toggle,
} from './views.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const NEXT = '2026-01-14';
const LATER = Date.parse('2026-02-01T12:00:00-08:00');
const at = (hhmm: string, day = DAY) => `${day}T${hhmm}:00-08:00`;
const saved = (name: string) => SAVED.find(s => s.name === name)!.view;

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  publishDay(
    db,
    DAY,
    Evidence.parse({
      spans: [
        { kind: 'place', start: at('07:00'), end: at('08:30'), label: 'Home' },
        { kind: 'activity', start: at('07:00'), end: at('08:00'), label: 'guitar' },
        { kind: 'place', start: at('09:00'), end: at('15:00'), label: 'Office', workplace: true },
        { kind: 'activity', start: at('10:00'), end: at('12:00'), label: 'assembly', job: 'Acme:Widget' },
      ],
      lines: [{ job: 'Acme:Widget', hours: 2, note: 'Assembly' }],
      warnings: ['No location after 3 PM'],
    }),
    TZ,
  );
  const lunch = { start: Date.parse(at('12:00')), end: Date.parse(at('13:00')), hours: 0, note: 'Dentist' };
  answerGap(db, DAY, { ...lunch, job: '' });
  db.insert(schema.jot)
    .values({ id: crypto.randomUUID(), workDate: DAY, at: new Date(at('14:00')), text: 'Printer, then guitar' })
    .run();
  db.insert(schema.capture)
    .values({ id: 'c', workDate: DAY, at: new Date(at('13:30')), kind: 'idea', text: 'Shorter bracket', url: 'x' })
    .run();
});
const full = () => readDay(db, DAY, LATER)!;
const kinds = (...shown: Label[]) => [...new Set(showDay(full(), shown).timeline?.marks.map(m => m.kind))].sort();

test('a view survives being written down, and nonsense shows everything', () => {
  for (const { view } of SAVED) expect(parseView(formatView(view))).toEqual(view);
  expect(parseView('except:food,horoscope')).toEqual({ mode: 'except', labels: ['food'] });
  for (const bad of [undefined, null, 7, '', 'food', 'all:food']) expect(parseView(bad)).toEqual(EVERYTHING);
});

test('toggling hides and shows, and landing on a saved view is that view', () => {
  const noFood = toggle(EVERYTHING, 'food');
  expect(labelsOf(noFood)).toEqual(LABELS.filter(l => l !== 'food'));
  expect(savedAs(noFood)).toBeUndefined();
  expect(toggle(noFood, 'food')).toEqual(EVERYTHING);
  // Reached by hiding, but kept as the "only" it's saved as.
  const byHiding = LABELS.filter(l => !labelsOf(saved('Trainer')).includes(l)).reduce(toggle, EVERYTHING);
  expect(byHiding).toEqual(saved('Trainer'));
});

test('everything on a day is under a label', () => {
  expect(showDay(full(), LABELS)).toEqual(full());
  expect(kinds()).toEqual([]);
  expect(kinds('work')).toEqual(['gap', 'work']);
  expect(kinds('personal')).toEqual(['answer', 'personal']);
  expect(kinds('places')).toEqual(['place']);
  // These could be about either.
  expect(kinds('work', 'personal')).toEqual(['answer', 'capture', 'gap', 'jot', 'personal', 'work']);
});

test('nothing about work, places, or gaps is in what a trainer sees', () => {
  const shown = showDay(full(), labelsOf(saved('Trainer')));
  expect(shown).toMatchObject({ answers: [], lines: [], warnings: [], timeline: null });
  expect(JSON.stringify(shown)).not.toMatch(/Widget|Assembly|Dentist|Office|Home|Printer|bracket|location/i);
});

test("a timeline is trimmed to what's left", () => {
  const personal = showDay(full(), ['personal']).timeline!;
  expect([clock24(personal.start, TZ), clock24(personal.end, TZ)]).toEqual(['06:54', '13:06']);
  expect(personal.segments.map(s => s.state)).toEqual(['personal', 'personal']);
  const work = showDay(full(), ['work']).timeline!;
  expect(work.start).toBe(Date.parse(at('09:00')) - 6 * MINUTE);
});

test('hiding something that needs an answer is said', () => {
  const hides = (...shown: Label[]) => hidesTodo(full(), showDay(full(), shown));
  expect(hides(...LABELS)).toBe(false);
  expect(hides(...labelsOf(saved('Work')))).toBe(false);
  expect(hides(...labelsOf(saved('Trainer')))).toBe(true);
  // The note to sort.
  expect(hides('work')).toBe(true);
});

test("a night's sleep is left out, and the time skipped doesn't tell when hidden things were", () => {
  const spans = [{ kind: 'activity', start: at('09:00', NEXT), end: at('10:00', NEXT), label: 'guitar' }];
  publishDay(db, NEXT, Evidence.parse({ spans, lines: [] }), TZ);
  saveSleep(db, NEXT, { start: '23:00', end: '07:00' }, LATER, TZ);
  const night = (...shown: Label[]) => readNight(db, showDay(readDay(db, NEXT, LATER)!, shown), LATER, TZ, shown);
  expect(night(...LABELS).parts.map(p => p.kind)).toEqual(['skipped', 'sleep', 'skipped']);
  const awake = night('work', 'personal');
  expect(awake).toMatchObject({ sleep: null, guess: null, recent: null, times: { start: '', end: '' } });
  expect(awake.parts.map(p => [p.kind, clock24(p.start, TZ), clock24(p.end, TZ)])).toEqual([
    ['skipped', '15:06', '08:54'],
  ]);
  expect(night('food').parts).toEqual([]);
  expect(night('personal').parts.map(p => clock24(p.start, TZ))).toEqual(['13:06']);
});
