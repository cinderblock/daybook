import { beforeEach, expect, test } from 'bun:test';

import { activePlan, checkIn, endPlan, momentAt, quietNow, recentJobs } from './checkin.ts';
import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb } from './db/index.ts';
import { runNudges } from './nudger.ts';
import { type Delivery, type Message, addDevice, vapidKeys } from './push.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const WIDGET = 'Acme:Widget';
const iso = (hhmm: string) => `${DAY}T${hhmm}:00-08:00`;
const at = (hhmm: string) => Date.parse(iso(hhmm));

let db: Db;
let inbox: Message[];
let reply: Delivery;
const send = async (_: unknown, message: Message) => {
  inbox.push(message);
  return reply;
};
const nudge = (hhmm: string) => runNudges(db, send, at(hhmm), TZ);

/** At the office from 9:00, working 9:00–10:00, reported up to `until`. */
function report(until: string, activityEnd = '10:00', workplace = true) {
  const spans = [
    { kind: 'place', start: iso('09:00'), end: iso(until), label: 'Office', workplace },
    { kind: 'activity', start: iso('09:00'), end: iso(activityEnd), label: 'assembly' },
  ];
  publishDay(db, DAY, Evidence.parse({ spans, lines: [], coveredTo: iso(until) }), TZ);
}

beforeEach(() => {
  db = openDb(':memory:');
  inbox = [];
  reply = 'sent';
  addDevice(db, { endpoint: 'https://push.example.com/1', p256dh: 'k', auth: 'a' });
});

test('45 quiet minutes at work earn one nudge', async () => {
  report('10:40');
  expect(await nudge('10:44')).toBeNull();
  report('10:50');
  expect(await nudge('10:50')).toEqual({ kind: 'quiet', about: at('10:00'), job: null });
  expect(inbox).toEqual([{ title: 'Quiet since 10:00 AM', body: 'What are you up to?', url: '/now' }]);
  report('11:30');
  expect(await nudge('11:30')).toBeNull();
  // Working again, then quiet again.
  report('12:30', '11:40');
  expect(await nudge('12:30')).toEqual({ kind: 'quiet', about: at('11:40'), job: null });
});

test('no nudge away from work, or when reports have stopped', async () => {
  report('11:00', '10:00', false);
  expect(await nudge('11:00')).toBeNull();
  report('11:00');
  expect(await nudge('11:25')).toBeNull();
  expect(await nudge('11:10')).not.toBeNull();
});

test('a reviewed day is not live', () => {
  report('11:00');
  expect(readDay(db, DAY)!.live).toBe(true);
  publishDay(db, DAY, Evidence.parse({ spans: [], lines: [] }), TZ);
  expect(readDay(db, DAY)!.live).toBe(false);
});

test('a plan keeps nudges away, then asks once when it is up', async () => {
  report('10:20');
  expect(quietNow(momentAt(db, at('10:20'), TZ))).toBe(at('10:00'));
  checkIn(db, { start: at('10:00'), end: at('12:00'), job: WIDGET, note: 'Soldering' }, at('10:20'), TZ);
  expect(readDay(db, DAY)!.lines).toMatchObject([{ job: WIDGET, hours: 2, note: 'Soldering' }]);
  report('11:30');
  expect(await nudge('11:30')).toBeNull();
  report('12:01');
  expect(await nudge('12:01')).toMatchObject({ kind: 'plan' });
  expect(inbox).toEqual([{ title: 'Soldering: until 12:00 PM', body: "Time's up. Still at it?", url: '/now' }]);
  report('12:50');
  expect(await nudge('12:50')).toBeNull();
});

test('a plan works on a day nothing else has reported', async () => {
  checkIn(db, { start: at('14:00'), end: at('15:00'), job: null, note: '' }, at('14:00'), TZ);
  expect(readDay(db, DAY)!.timeline).not.toBeNull();
  expect(await nudge('15:01')).toMatchObject({ kind: 'plan', job: null });
  expect(inbox[0]!.title).toBe('Your break: until 3:00 PM');
});

test('something new, or finishing early, cuts a plan short', () => {
  checkIn(db, { start: at('14:00'), end: at('16:00'), job: WIDGET, note: '' }, at('14:00'), TZ);
  checkIn(db, { start: at('14:30'), end: at('15:30'), job: 'Globex:Website', note: '' }, at('14:30'), TZ);
  endPlan(db, at('14:45'));
  expect(activePlan(db, at('14:46'))).toBeNull();
  expect(readDay(db, DAY)!.answers).toMatchObject([
    { job: WIDGET, end: at('14:30'), hours: 0.5 },
    { job: 'Globex:Website', end: at('14:45'), hours: 0.25 },
  ]);
  expect(recentJobs(db)).toEqual(['Globex:Website', WIDGET]);
});

test('a check-in stays inside its work day', () => {
  const start = at('23:00');
  expect(() => checkIn(db, { start, end: start + 8 * 3_600_000, job: null, note: '' }, start, TZ)).toThrow('6 AM');
  expect(() => checkIn(db, { start, end: start, job: null, note: '' }, start, TZ)).toThrow('before it starts');
});

test('a device that is gone is forgotten, and the push keys never change', async () => {
  reply = 'gone';
  report('11:00');
  await nudge('11:00');
  report('12:30', '11:10');
  expect(await nudge('12:30')).toBeNull();
  expect(inbox).toHaveLength(1);
  expect(vapidKeys(db)).toEqual(vapidKeys(db));
});
