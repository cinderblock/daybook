import { beforeEach, expect, test } from 'bun:test';
import { eq } from 'drizzle-orm';

import { activePlan, checkIn, endPlan, momentAt, quietNow, recentJobs, recentTime } from './checkin.ts';
import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb, schema } from './db/index.ts';
import { addBlock } from './fill.ts';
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

/** Put an event on a calendar, as a read would. */
function planEvent(start: string, end: string, title: string, hidden = false) {
  const { calendar, calendarAccount, calendarEvent } = schema;
  db.insert(calendarAccount).values({ email: 'me@example.com', token: '' }).onConflictDoNothing().run();
  db.insert(calendar)
    .values({ id: 1, account: 'me@example.com', sourceId: 'a', name: 'a' })
    .onConflictDoNothing()
    .run();
  const when = { startAt: new Date(at(start)), endAt: new Date(at(end)), workDate: DAY };
  db.insert(calendarEvent)
    .values({ calendarId: 1, uid: title, title, private: hidden, ...when })
    .run();
}

test('an event keeps nudges away, then one asks what it was for', async () => {
  planEvent('10:00', '11:30', 'Design review');
  report('11:20');
  expect(await nudge('11:20')).toBeNull();
  // The check-in page still offers the whole quiet stretch.
  expect(quietNow(momentAt(db, at('11:20'), TZ))).toBe(at('10:00'));
  report('11:35');
  expect(await nudge('11:36')).toMatchObject({ kind: 'event', about: at('11:30') });
  expect(inbox).toEqual([
    {
      title: 'Design review, 10:00–11:30 AM',
      body: 'What was it for?',
      url: `/day/${DAY}?nudge=&event=${at('10:00')}`,
    },
  ]);
  report('11:40');
  expect(await nudge('11:40')).toBeNull();
});

test('no event nudge when it was filled in, worked through, or somewhere else', async () => {
  planEvent('10:00', '10:30', 'Call');
  report('10:35', '10:25');
  expect(await nudge('10:35')).toBeNull();
  report('10:35', '10:00', false);
  expect(await nudge('10:35')).toBeNull();
  report('10:35');
  checkIn(db, { start: at('10:00'), end: at('10:30'), job: WIDGET, note: '' }, at('10:30'), TZ);
  expect(await nudge('10:35')).toBeNull();
});

test('a private event is not named in a notification', async () => {
  planEvent('10:00', '10:30', 'Doctor', true);
  report('10:35');
  await nudge('10:35');
  expect(inbox[0]!.title).toBe('Private event, 10:00–10:30 AM');
});

test('finished days still to send are asked about once a day, until they are sent', async () => {
  const lines = [{ job: WIDGET, hours: 2, note: '' }];
  const publish = (date: string, coveredTo: string | null = null) =>
    publishDay(db, date, Evidence.parse({ spans: [], lines, coveredTo }), TZ);
  const markSent = (date: string) =>
    db
      .update(schema.line)
      .set({ sentAt: new Date(), sentHours: 2, sentNote: '' })
      .where(eq(schema.line.workDate, date))
      .run();
  const later = (days: number) => runNudges(db, send, at('10:00') + days * 24 * 3_600_000, TZ);
  publish('2026-01-10');
  publish('2026-01-11');
  // Still waiting for its review, and still under way.
  publish('2026-01-12', '2026-01-12T17:00:00-08:00');
  publish(DAY);
  expect(await nudge('09:59')).toBeNull();
  expect(await nudge('10:00')).toMatchObject({ kind: 'unsent', days: ['2026-01-10', '2026-01-11'] });
  expect(inbox[0]).toMatchObject({ url: '/day/2026-01-10?nudge=', lasting: true });
  expect(await nudge('15:00')).toBeNull();
  markSent('2026-01-10');
  markSent(DAY);
  expect(await later(1)).toMatchObject({ kind: 'unsent', days: ['2026-01-11'] });
  markSent('2026-01-11');
  expect(await later(2)).toBeNull();
});

test('asking about days to send does not use up a quiet nudge', async () => {
  publishDay(db, '2026-01-12', Evidence.parse({ spans: [], lines: [{ job: WIDGET, hours: 1, note: '' }] }), TZ);
  report('10:20');
  expect(await nudge('10:20')).toMatchObject({ kind: 'unsent' });
  report('10:50');
  expect(await nudge('10:50')).toMatchObject({ kind: 'quiet' });
});

test('what just finished is said backward, down to getting there', () => {
  report('11:20');
  const recent = (hhmm: string) => recentTime(momentAt(db, at(hhmm), TZ), TZ);
  const add = (start: string, end: string) =>
    addBlock(db, DAY, { start: at(start), end: at(end), job: WIDGET, note: '' }, at('11:30'), TZ);
  const arrived = { at: at('09:00'), place: 'Office' };
  expect(recent('11:30')).toEqual({ end: null, lengths: [15, 30, 60, 90, 120], since: [arrived] });
  add('11:00', '11:30');
  // A few minutes later, the time before it is still next.
  expect(recent('11:35')).toEqual({ end: at('11:00'), lengths: [15, 30, 60, 90, 120], since: [arrived] });
  add('10:00', '11:00');
  expect(recent('11:35')).toEqual({ end: at('10:00'), lengths: [15, 30, 60, 90, 120], since: [arrived] });
  add('09:00', '10:00');
  expect(recent('11:35')).toMatchObject({ end: at('09:00'), since: [] });
  // Once there's something new to say, it starts from now again, and stops at what was said.
  expect(recent('12:10')).toEqual({ end: null, lengths: [15, 30], since: [{ at: at('11:30'), place: null }] });
});

test('what just finished ends where a plan still running began', () => {
  checkIn(db, { start: at('14:00'), end: at('16:00'), job: WIDGET, note: '' }, at('14:00'), TZ);
  expect(recentTime(momentAt(db, at('14:30'), TZ), TZ)).toMatchObject({ end: at('14:00'), since: [] });
});

test('nothing just finished as the day begins', () => {
  expect(recentTime(momentAt(db, at('06:10'), TZ), TZ)).toBeNull();
  expect(recentTime(momentAt(db, at('06:20'), TZ), TZ)).toEqual({ end: null, lengths: [15], since: [] });
});
