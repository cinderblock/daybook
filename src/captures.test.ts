import { afterEach, beforeEach, expect, test } from 'bun:test';

import { IdeaDuJour } from './captures/idea-du-jour.ts';
import { Captures, capturesOn } from './captures.ts';
import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb } from './db/index.ts';
import { readNight } from './sleep.ts';
import { FakeIdeaDuJour, type FakeItem } from './testing/fake-idea-du-jour.ts';
import { formatRange } from './time.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const MINUTE = 60_000;
const at = (hhmm: string, day = DAY) => Date.parse(`${day}T${hhmm}:00-08:00`);
const NOW = at('18:00', '2026-01-14');
const item = (id: string, createdTs: number, more: Partial<FakeItem> = {}): FakeItem => ({
  id,
  createdTs,
  kind: 'note',
  title: null,
  summary: null,
  body: 'words',
  ...more,
});

let db: Db;
let fake: FakeIdeaDuJour;
let captures: Captures;
beforeEach(() => {
  db = openDb(':memory:');
  fake = new FakeIdeaDuJour();
  captures = new Captures(db, new IdeaDuJour(fake.url, fake.token), TZ, NOW);
});
afterEach(() => fake.stop());

test('a capture shows by its best name, on the work day it was made', async () => {
  fake.items = [
    item('a', at('10:00'), { kind: 'idea', title: 'A shorter\n bracket', body: 'long' }),
    item('b', at('11:00'), { summary: 'In short', body: 'long' }),
    item('c', at('12:00'), { body: `${'word '.repeat(40)}` }),
    item('d', at('13:00'), { body: '' }),
    // Before 6 AM is still the day before.
    item('e', at('01:30', '2026-01-14')),
  ];
  await captures.readDue(NOW);
  const on = capturesOn(db, DAY);
  expect(on[0]).toEqual({ at: at('10:00'), kind: 'idea', text: 'A shorter bracket', url: `${fake.url}/items/a` });
  expect(on.map(c => c.text.length <= 121)).not.toContain(false);
  expect(on.map(c => c.text).slice(1)).toEqual([
    'In short',
    expect.stringMatching(/word…$/),
    '(not transcribed yet)',
    'words',
  ]);
});

test('reading again takes changes and removals, and waits five minutes', async () => {
  fake.items = [item('a', at('10:00')), item('b', at('11:00')), item('old', at('10:00', '2025-11-01'))];
  await captures.readDue(NOW);
  fake.items = [item('a', at('10:00'), { title: 'Now it has a name' })];
  await captures.readDue(NOW + MINUTE);
  expect(capturesOn(db, DAY)).toHaveLength(2);
  await captures.readDue(NOW + 5 * MINUTE);
  expect(capturesOn(db, DAY).map(c => c.text)).toEqual(['Now it has a name']);
  expect(capturesOn(db, '2025-11-01')).toEqual([]);
});

test('with more than it sends at once, the ones left out stay as they were', async () => {
  fake.items = [item('first', at('08:00'))];
  await captures.readDue(NOW);
  fake.items.push(...Array.from({ length: 500 }, (_, i) => item(`n${i}`, at('09:00') + i * 1000)));
  await captures.readDue(NOW + 5 * MINUTE);
  expect(capturesOn(db, DAY)).toHaveLength(501);
});

test('a failure keeps what was read, and is worth saying after half an hour', async () => {
  fake.items = [item('a', at('10:00'))];
  await captures.readDue(NOW);
  fake.down = 500;
  await expect(captures.readDue(NOW + 5 * MINUTE)).rejects.toThrow('answered 500');
  expect(capturesOn(db, DAY)).toHaveLength(1);
  expect(captures.overdue(NOW + 30 * MINUTE)).toBe(false);
  expect(captures.overdue(NOW + 31 * MINUTE)).toBe(true);
  fake.down = null;
  await captures.readDue(NOW + 35 * MINUTE);
  expect(captures.overdue(NOW + 36 * MINUTE)).toBe(false);
});

test('on the timeline it is a moment that adds no time and fills no gap, and a sign of being awake', async () => {
  const publish = (day: string, from: string, to: string) =>
    publishDay(
      db,
      day,
      Evidence.parse({
        spans: [
          {
            kind: 'place',
            start: `${day}T${from}:00-08:00`,
            end: `${day}T${to}:00-08:00`,
            label: 'O',
            workplace: true,
          },
        ],
        lines: [],
      }),
      TZ,
    );
  publish(DAY, '09:00', '12:00');
  publish('2026-01-14', '10:00', '11:00');
  fake.items = [
    item('a', at('10:00'), { title: 'Bracket' }),
    item('b', at('23:30')),
    item('c', at('07:45', '2026-01-14')),
  ];
  await captures.readDue(NOW);
  const day = readDay(db, DAY, NOW)!;
  const marks = day.timeline!.marks.map(m => [m.kind, formatRange(m.start, m.end ?? m.start, TZ)]);
  expect(marks).toEqual([
    ['place', '9:00–9:00 AM'],
    ['gap', '9:00 AM–12:00 PM'],
    ['capture', '10:00–10:00 AM'],
    ['capture', '11:30–11:30 PM'],
  ]);
  expect(day.lines).toEqual([]);
  const { guess } = readNight(db, readDay(db, '2026-01-14', NOW)!, NOW, TZ);
  expect(formatRange(guess!.start, guess!.end, TZ)).toBe('11:30 PM–7:45 AM');
});
