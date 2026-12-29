import { beforeEach, expect, test } from 'bun:test';

import { momentAt, quietNow } from './checkin.ts';
import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb } from './db/index.ts';
import { dropJot, jotsOn, markSorted, readJot, saveJot, sortedOn } from './jots.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const ID = '6f0b1f0e-6a51-4a0c-9a53-3f1c4e0f7a11';
const iso = (hhmm: string) => `${DAY}T${hhmm}:00-08:00`;
const at = (hhmm: string) => Date.parse(iso(hhmm));
const text = '30 min on the printer, cleaning before that';

let db: Db;
beforeEach(() => {
  db = openDb(':memory:');
});

test('words are kept as written, on a day nothing has reported, and add no hours', () => {
  saveJot(db, { id: ID, text }, at('16:00'), TZ);
  const view = readDay(db, DAY)!;
  expect(view.lines).toEqual([]);
  expect(view.timeline!.marks).toEqual([{ start: at('16:00'), end: null, kind: 'jot', text, jot: ID }]);
  // Before 6 AM is still the day before.
  saveJot(db, { id: crypto.randomUUID(), text: 'late' }, Date.parse('2026-01-14T01:00:00-08:00'), TZ);
  expect(jotsOn(db, DAY)).toHaveLength(2);
});

test('saving it again changes the words and not the time, until it is sorted', () => {
  saveJot(db, { id: ID, text }, at('16:00'), TZ);
  saveJot(db, { id: ID, text: 'better words' }, at('16:05'), TZ);
  expect(jotsOn(db, DAY)).toEqual([{ id: ID, at: at('16:00'), text: 'better words' }]);
  markSorted(db, DAY, [ID], at('17:00'));
  expect(jotsOn(db, DAY)).toEqual([]);
  expect(readJot(db, ID)).toBeNull();
  expect(() => saveJot(db, { id: ID, text }, at('17:05'), TZ)).toThrow('already sorted');
});

test('it can be taken back', () => {
  saveJot(db, { id: ID, text }, at('16:00'), TZ);
  dropJot(db, ID);
  expect(jotsOn(db, DAY)).toEqual([]);
});

test('sending the day keeps it, until the sender says it is sorted', () => {
  saveJot(db, { id: ID, text }, at('16:00'), TZ);
  publishDay(db, DAY, Evidence.parse({ spans: [], lines: [] }), TZ);
  expect(jotsOn(db, DAY)).toHaveLength(1);
  publishDay(db, '2026-01-12', Evidence.parse({ spans: [], lines: [], sorted: [ID] }), TZ);
  expect(jotsOn(db, DAY)).toHaveLength(1);
  publishDay(db, DAY, Evidence.parse({ spans: [], lines: [], sorted: [ID] }), TZ);
  expect(jotsOn(db, DAY)).toEqual([]);
});

test('a note sent with the day arrives once, and stays sorted', () => {
  const send = (sorted: string[] = [], written = iso('16:00')) =>
    publishDay(db, DAY, Evidence.parse({ spans: [], lines: [], notes: [{ id: ID, at: written, text }], sorted }), TZ);
  send();
  send();
  expect(jotsOn(db, DAY)).toEqual([{ id: ID, at: at('16:00'), text }]);
  expect(sortedOn(db, DAY)).toEqual([]);
  send([ID]);
  send();
  expect(jotsOn(db, DAY)).toEqual([]);
  expect(sortedOn(db, DAY)).toEqual([ID]);
  expect(() => send([], '2026-01-14T06:30:00-08:00')).toThrow("isn't in the work day");
});

test('a note can arrive and be sorted together', () => {
  const notes = [{ id: ID, at: iso('16:00'), text }];
  publishDay(db, DAY, Evidence.parse({ spans: [], lines: [], notes, sorted: [ID] }), TZ);
  expect(jotsOn(db, DAY)).toEqual([]);
});

test('quiet time starts over once something was said about it', () => {
  const place = { kind: 'place', start: iso('09:00'), end: iso('11:00'), label: 'Office', workplace: true };
  publishDay(db, DAY, Evidence.parse({ spans: [place], lines: [], coveredTo: iso('11:00') }), TZ);
  expect(quietNow(momentAt(db, at('11:00'), TZ))).toBe(at('09:00'));
  saveJot(db, { id: ID, text }, at('10:40'), TZ);
  expect(quietNow(momentAt(db, at('11:00'), TZ))).toBe(at('10:40'));
});
