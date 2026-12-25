import { beforeEach, expect, test } from 'bun:test';

import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb } from './db/index.ts';
import { readNight, removeSleep, saveSleep, sleepBetween } from './sleep.ts';
import { formatDuration, formatRange } from './time.ts';

const TZ = 'America/Los_Angeles';
const TUE = '2026-01-13';
const WED = '2026-01-14';
const LATER = Date.parse('2026-02-01T12:00:00-08:00');

let db: Db;
beforeEach(() => (db = openDb(':memory:')));

type Span = [kind: 'activity' | 'place' | 'travel', start: string, end: string];
const publish = (day: string, ...spans: Span[]) =>
  publishDay(
    db,
    day,
    Evidence.parse({
      spans: spans.map(([kind, start, end]) => ({
        kind,
        start: `${start}:00-08:00`,
        end: `${end}:00-08:00`,
        label: 'x',
      })),
      lines: [],
    }),
    TZ,
  );
const night = (day = WED, now = LATER) => readNight(db, readDay(db, day, now)!, now, TZ);
const shown = (s: { start: number; end: number } | null) => s && formatRange(s.start, s.end, TZ);
const parts = (day = WED, now = LATER) => night(day, now).parts.map(p => `${p.kind} ${shown(p)}`);

test('the quiet between two days is offered as sleep, and being at home is not being awake', () => {
  publish(TUE, ['activity', `${TUE}T09:00`, `${TUE}T17:00`], ['activity', `${TUE}T22:00`, `${WED}T01:10`]);
  publish(WED, ['place', `${WED}T06:00`, `${WED}T09:30`], ['travel', `${WED}T09:30`, `${WED}T10:00`]);
  expect(shown(night().guess)).toBe('1:10–9:30 AM');
  expect(night().times).toEqual({ start: '01:10', end: '09:30' });
  expect(night().recent).toBeNull();
  // The timelines end six minutes either side, which isn't worth a line.
  expect(parts()).toEqual(['sleep 1:10–9:30 AM']);
});

test('a night that runs past 6 AM is one night, even when something was recorded before 6', () => {
  publish(TUE, ['activity', `${TUE}T20:00`, `${TUE}T21:00`], ['activity', `${WED}T05:30`, `${WED}T05:50`]);
  publish(WED, ['activity', `${WED}T07:00`, `${WED}T08:00`]);
  expect(shown(night().guess)).toBe('9:00 PM–5:30 AM');
  saveSleep(db, WED, { start: '22:15', end: '05:20' }, LATER, TZ);
  // It's inside Tuesday's timeline, where it's drawn to scale.
  const { start, end } = readDay(db, TUE, LATER)!.timeline!;
  expect(sleepBetween(db, { start, end }).map(shown)).toEqual(['10:15 PM–5:20 AM']);
  expect(parts()).toEqual(['sleep 10:15 PM–5:20 AM', 'skipped 5:56–6:54 AM']);
});

test('no guess without something on both sides, or when the night was busy', () => {
  publish(WED, ['activity', `${WED}T09:00`, `${WED}T10:00`]);
  expect(night().guess).toBeNull();
  expect(parts()).toEqual([]);
  publish(TUE, ['activity', `${TUE}T12:00`, `${TUE}T23:00`], ['activity', `${WED}T01:30`, `${WED}T05:59`]);
  publish(WED, ['activity', `${WED}T08:00`, `${WED}T10:00`]);
  expect(night().guess).toBeNull();
  expect(parts()).toEqual(['skipped 6:05–7:54 AM']);
});

test('this morning, looking at it is the first sign of being up', () => {
  publish(TUE, ['activity', `${TUE}T20:00`, `${TUE}T23:00`]);
  publish(WED, ['place', `${WED}T06:00`, `${WED}T07:45`]);
  expect(shown(night(WED, Date.parse(`${WED}T07:45:00-08:00`)).guess)).toBe('11:00 PM–7:45 AM');
  // By the afternoon it says nothing about the morning.
  expect(night(WED, Date.parse(`${WED}T15:00:00-08:00`)).guess).toBeNull();
});

test('saving, averaging, and removing a night', () => {
  publish(TUE, ['activity', `${TUE}T09:00`, `${TUE}T20:00`]);
  publish(WED, ['activity', `${WED}T10:00`, `${WED}T11:00`]);
  saveSleep(db, TUE, { start: '01:00', end: '07:00' }, LATER, TZ);
  saveSleep(db, WED, { start: '23:30', end: '07:30' }, LATER, TZ);
  saveSleep(db, WED, { start: '23:30', end: '08:30' }, LATER, TZ);
  // A week before, so it isn't in the average.
  saveSleep(db, '2026-01-07', { start: '01:00', end: '02:00' }, LATER, TZ);
  expect(night().recent).toEqual({ nights: 2, average: 7.5 * 3_600_000 });
  expect(parts()).toEqual(['skipped 8:06–11:30 PM', 'sleep 11:30 PM–8:30 AM', 'skipped 8:30–9:54 AM']);
  removeSleep(db, WED);
  expect(night().sleep).toBeNull();
  // Fourteen quiet hours are more than a night.
  expect(night().guess).toBeNull();
  expect(parts()).toEqual(['skipped 8:06 PM–9:54 AM']);
});

test('times that make no sense are refused', () => {
  const save = (start: string, end: string, now = LATER) => saveSleep(db, WED, { start, end }, now, TZ);
  expect(() => save('07:00', '01:00')).toThrow('ends before');
  expect(() => save('12:00', '09:00')).toThrow('more than 16 hours');
  expect(() => save('23:00', '07:00', Date.parse(`${WED}T06:30:00-08:00`))).toThrow("hasn't ended");
});

test('lengths read as people say them', () => {
  const min = 60_000;
  expect([45, 60, 460, 1440, 51 * 60].map(m => formatDuration(m * min))).toEqual([
    '45 min',
    '1 h',
    '7 h 40 min',
    '1 day',
    '2 days 3 h',
  ]);
});
