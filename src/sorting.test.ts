import { afterEach, beforeEach, expect, test } from 'bun:test';

import { Claude } from './assistant/claude.ts';
import { likelyJobs, momentAt } from './checkin.ts';
import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb } from './db/index.ts';
import { runNudges } from './nudger.ts';
import { type Message, addDevice } from './push.ts';
import { readSorting, runAutoSort, setSorting, setSortsByItself, sortActivity } from './sorting.ts';
import { FakeClaude } from './testing/fake-claude.ts';
import { FakeLibreHours } from './testing/fake-librehours.ts';
import { LibreHours } from './timesheet/librehours.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const WIDGET = 'Acme:Widget';
const TOOLS = 'Internal:Tools';
const iso = (hhmm: string, day = DAY) => `${day}T${hhmm}:00-08:00`;
const at = (hhmm: string) => Date.parse(iso(hhmm));

let db: Db;
let fake: FakeClaude;
let hours: FakeLibreHours;
let claude: Claude;
let sheet: LibreHours;
beforeEach(() => {
  db = openDb(':memory:');
  fake = new FakeClaude();
  hours = new FakeLibreHours();
  claude = new Claude(fake.key, fake.url);
  sheet = new LibreHours(hours.url, hours.token);
});
afterEach(() => {
  fake.stop();
  hours.stop();
});

const activity = (start: string, end: string, label: string) => ({
  kind: 'activity',
  start: iso(start),
  end: iso(end),
  label,
});
function report(until: string, ...spans: unknown[]) {
  const office = { kind: 'place', start: iso('09:00'), end: iso(until), label: 'Office', workplace: true };
  publishDay(db, DAY, Evidence.parse({ spans: [office, ...spans], lines: [], coveredTo: iso(until) }), TZ);
}
const morning = [activity('09:00', '10:00', 'widget-fw'), activity('10:00', '10:20', 'guitar')];
const kinds = () => Object.fromEntries(readSorting(db, DAY)!.map(s => [s.label, s.job ?? s.kind]));
/** Jobs by number: 1 Widget, 2 Administrative Work, 3 Website, 4 Tools. */
const reply = (...activities: unknown[]) => fake.next.push({ reply: { activities } });
const work = (number: number, job: number) => ({ number, kind: 'work', job });
const personal = (number: number) => ({ number, kind: 'personal', job: null });

test('activity is sorted once, and stays sorted when a new report replaces it', async () => {
  report('10:30', ...morning);
  reply(work(1, 1), personal(2));
  expect(await sortActivity(db, claude, sheet, DAY)).toBe(2);
  expect(kinds()).toEqual({ 'widget-fw': WIDGET, guitar: 'personal' });
  report('11:30', ...morning, activity('10:40', '11:10', 'widget-fw'));
  expect(
    readDay(db, DAY)!
      .timeline!.marks.filter(m => m.kind === 'work')
      .map(m => m.text),
  ).toEqual(['Widget: widget-fw', 'Widget: widget-fw']);
  // Hours still wait for the review.
  expect(readDay(db, DAY)!.lines).toEqual([]);
  expect(await sortActivity(db, claude, sheet, DAY)).toBe(0);
  expect(fake.requests).toHaveLength(1);
});

test('what was said by hand stands, and becomes an example', async () => {
  report('10:30', ...morning);
  setSorting(db, DAY, { label: 'widget-fw', job: TOOLS });
  reply({ number: 1, kind: 'unsure', job: null });
  await sortActivity(db, claude, sheet, DAY);
  expect(kinds()).toEqual({ 'widget-fw': TOOLS, guitar: 'unsure' });
  expect(fake.lastText).toContain('1. guitar (20 min)');
  expect(fake.lastText).toContain('widget-fw: 4');
});

test('reviewed days are examples, and end the sorting', async () => {
  const spans = [{ ...activity('09:00', '10:00', 'bracket'), start: iso('09:00', '2026-01-12'), job: WIDGET }];
  spans[0]!.end = iso('10:00', '2026-01-12');
  publishDay(db, '2026-01-12', Evidence.parse({ spans, lines: [] }), TZ);
  expect(readSorting(db, '2026-01-12')).toBeNull();
  report('10:30', ...morning);
  reply(personal(1));
  await sortActivity(db, claude, sheet, DAY);
  expect(fake.lastText).toContain('bracket: 1');
  // It said nothing about the second one.
  expect(kinds()).toEqual({ 'widget-fw': 'personal', guitar: 'unsure' });
});

test('by itself, it sorts only when switched on, something is new, and half an hour has passed', async () => {
  const run = (hhmm: string) => runAutoSort(db, claude, sheet, at(hhmm), TZ);
  report('10:30', ...morning);
  expect(await run('10:30')).toBe(0);
  setSortsByItself(db, true);
  reply(work(1, 1), personal(2));
  expect(await run('10:30')).toBe(2);
  report('10:50', ...morning, activity('10:30', '10:50', 'site'));
  expect(await run('10:50')).toBe(0);
  fake.next.push({ status: 400 });
  await expect(run('11:01')).rejects.toThrow('Claude');
  // A failure waits for the next turn too.
  expect(await run('11:02')).toBe(0);
  reply(work(1, 3));
  expect(await run('11:32')).toBe(1);
  expect(await run('12:30')).toBe(0);
  expect(fake.requests).toHaveLength(3);
});

test('a nudge asks about the last job, and it comes first when answering', async () => {
  const inbox: Message[] = [];
  addDevice(db, { endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' });
  report('11:30', ...morning, activity('10:20', '10:40', 'site'));
  setSorting(db, DAY, { label: 'widget-fw', job: WIDGET });
  setSorting(db, DAY, { label: 'site', job: 'Globex:Website' });
  const send = async (_: unknown, m: Message) => (inbox.push(m), 'sent' as const);
  expect(await runNudges(db, send, at('11:30'), TZ)).toMatchObject({ kind: 'quiet', job: 'Globex:Website' });
  expect(inbox[0]).toMatchObject({ title: 'Quiet since 10:40 AM', body: 'Still on Website?' });
  expect(likelyJobs(db, momentAt(db, at('11:30'), TZ))).toEqual(['Globex:Website', WIDGET]);
});
