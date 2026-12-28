import { beforeEach, expect, test } from 'bun:test';

import { Evidence, answerGap, publishDay, readDay } from './days.ts';
import { type Db, openDb } from './db/index.ts';
import { readNight } from './sleep.ts';
import { clock24 } from './time.ts';
import { labelsOf, SAVED, showDay } from './views.ts';
import { readWorkouts, removeWorkout, saveWorkout, usualWorkouts } from './workouts.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const NOW = Date.parse('2026-01-20T12:00:00-08:00');
const at = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00-08:00`);
const iso = (hhmm: string) => new Date(at(hhmm)).toISOString();
const rows = { id: '', what: 'Rowing, 5 x 500 m', start: '10:00', end: '11:00' };

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
  const spans = [
    { kind: 'place', start: iso('09:00'), end: iso('12:00'), label: 'Office', workplace: true },
    { kind: 'activity', start: iso('10:40'), end: iso('10:50'), label: 'prompts', job: 'Acme:Widget' },
  ];
  publishDay(db, DAY, Evidence.parse({ spans, lines: [] }), TZ);
});
const save = (form: Partial<typeof rows> = {}, day = DAY) => saveWorkout(db, day, { ...rows, ...form }, NOW, TZ);
const timeline = () => readDay(db, DAY, NOW)!.timeline!;
const states = () => timeline().segments.map(s => `${s.state} ${clock24(s.start, TZ)}`);

test('a workout is added, changed, and removed', () => {
  save();
  const [first] = readWorkouts(db, DAY, TZ);
  expect(first).toMatchObject({ what: rows.what, start: at('10:00'), times: { start: '10:00', end: '11:00' } });
  save({ id: first!.id, end: '11:30' });
  expect(readWorkouts(db, DAY, TZ)).toMatchObject([{ id: first!.id, end: at('11:30') }]);
  expect(() => save({ id: first!.id }, '2026-01-14')).toThrow('removed');
  removeWorkout(db, DAY, first!.id);
  expect(readWorkouts(db, DAY, TZ)).toEqual([]);
});

test('times that make no sense are refused', () => {
  expect(() => save({ start: '' })).toThrow('Set both times');
  expect(() => save({ end: '09:00' })).toThrow('after the start');
  expect(() => save({}, '2026-01-20')).not.toThrow();
  expect(() => save({ end: '13:00' }, '2026-01-20')).toThrow('in the future');
});

test('it accounts for a gap, but not for work that was recorded, or what was said', () => {
  save();
  expect(states()).toEqual([
    'none 08:54',
    'gap 09:00',
    'workout 10:00',
    'work 10:40',
    'workout 10:50',
    'gap 11:00',
    'none 12:00',
  ]);
  expect(timeline().marks.filter(m => m.kind === 'workout')).toMatchObject([
    { start: at('10:00'), end: at('11:00'), text: rows.what },
  ]);
  answerGap(db, DAY, { start: at('09:00'), end: at('10:30'), job: '', hours: 0, note: '' });
  expect(states()).toContain('workout 10:30');
});

test('a trainer sees it, and hiding workouts hides it', () => {
  save();
  const day = readDay(db, DAY, NOW)!;
  const seen = (name: string) => showDay(day, labelsOf(SAVED.find(s => s.name === name)!.view)).timeline;
  expect(seen('Trainer')!.marks.map(m => m.kind)).toEqual(['workout']);
  expect(seen('Trainer')!.segments.every(s => s.state === 'workout')).toBe(true);
  expect(JSON.stringify(seen('Work'))).not.toContain('orkout');
});

test('a workout in the morning ends the night', () => {
  const spans = [{ kind: 'activity', start: `${DAY}T22:00:00-08:00`, end: `${DAY}T23:00:00-08:00`, label: 'guitar' }];
  publishDay(db, DAY, Evidence.parse({ spans, lines: [] }), TZ);
  publishDay(db, '2026-01-14', Evidence.parse({ spans: [], lines: [] }), TZ);
  save({ start: '07:00', end: '08:00' }, '2026-01-14');
  const { guess } = readNight(db, readDay(db, '2026-01-14', NOW)!, NOW, TZ);
  expect(clock24(guess!.end, TZ)).toBe('07:00');
});

test('the usual ones come first, with their last times', () => {
  save({ what: 'Run' }, '2026-01-14');
  save({}, '2026-01-15');
  save({ what: 'rowing, 5 x 500 M', start: '18:00', end: '18:45' }, '2026-01-16');
  expect(usualWorkouts(db, NOW, TZ)).toEqual([
    { what: 'rowing, 5 x 500 M', start: '18:00', end: '18:45' },
    { what: 'Run', start: '10:00', end: '11:00' },
  ]);
});
