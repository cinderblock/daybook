import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';

import { GoogleCalendar } from './calendar/google.ts';
import { Calendars, eventsOn, readAccounts } from './calendars.ts';
import { type Db, openDb, schema } from './db/index.ts';
import { sealWith } from './seal.ts';
import { FakeGoogle, googleEvent } from './testing/fake-google.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const ME = 'me@example.com';
const MINUTE = 60_000;
const iso = (hhmm: string, day = DAY) => `${day}T${hhmm}:00-08:00`;
const at = (hhmm: string, day = DAY) => Date.parse(iso(hhmm, day));
const NOW = at('18:00');

let db: Db;
let google: FakeGoogle;
let calendars: Calendars;
let log: ReturnType<typeof spyOn>;

beforeEach(() => {
  db = openDb(':memory:');
  google = new FakeGoogle();
  google.accounts[ME] = {
    calendars: [
      { id: ME, summary: ME, primary: true },
      { id: 'team', summary: 'Team' },
    ],
    events: { [ME]: [googleEvent('Design review', iso('10:00'), iso('11:00'))], team: [] },
  };
  const source = new GoogleCalendar({
    ...google.client,
    redirectUrl: 'https://daybook.example.com/calendar/callback',
    testUrl: google.url,
  });
  calendars = new Calendars(db, source, sealWith('s'.repeat(32), 'test'), TZ);
  // Failures are logged on purpose here.
  log = spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  google.stop();
  log.mockRestore();
});

async function connect(now = NOW): Promise<boolean> {
  const answer = await fetch(calendars.source.consentUrl('state', 'verifier'), { redirect: 'manual' });
  const back = new URL(answer.headers.get('location')!).searchParams;
  expect(back.get('state')).toBe('state');
  return calendars.connect(back.get('code')!, 'verifier', now);
}
const mine = () => google.accounts[ME]!.events[ME]!;
const titles = (day = DAY) => eventsOn(db, day).map(e => e.title);
const later = (minutes: number) => calendars.readDue(NOW + minutes * MINUTE);

test('connecting reads the account’s own calendar, and others when chosen', async () => {
  google.accounts[ME]!.events.team = [googleEvent('Standup', iso('09:00'), iso('09:15'))];
  expect(await connect()).toBe(true);
  expect(readAccounts(db)).toMatchObject([
    {
      email: ME,
      problem: null,
      calendars: [
        { name: 'Team', chosen: false },
        { name: ME, chosen: true },
      ],
    },
  ]);
  expect(eventsOn(db, DAY)).toEqual([{ start: at('10:00'), end: at('11:00'), title: 'Design review', private: false }]);

  const team = readAccounts(db)[0]!.calendars[0]!.id;
  await calendars.choose(team, true, NOW);
  expect(titles()).toEqual(['Standup', 'Design review']);
  await calendars.choose(team, false, NOW);
  expect(titles()).toEqual(['Design review']);
});

test('all of an account’s calendars can be switched at once', async () => {
  google.accounts[ME]!.events.team = [googleEvent('Standup', iso('09:00'), iso('09:15'))];
  await connect();
  await calendars.chooseAll(ME, true, NOW);
  expect(readAccounts(db)[0]!.calendars.every(c => c.chosen)).toBe(true);
  expect(titles()).toEqual(['Standup', 'Design review']);
  await calendars.chooseAll(ME, false, NOW);
  expect(readAccounts(db)[0]!.calendars.some(c => c.chosen)).toBe(false);
  expect(titles()).toEqual([]);
  await expect(calendars.chooseAll('gone@example.com', true, NOW)).rejects.toThrow('gone');
});

test('only busy events with a time of day that were not declined count', async () => {
  const rsvp = (responseStatus: string) => ({ attendees: [{ self: true, responseStatus }] });
  mine().push(
    { iCalUID: 'a', summary: 'Holiday', start: { date: DAY }, end: { date: '2026-01-14' } },
    googleEvent('Hold', iso('12:00'), iso('13:00'), { transparency: 'transparent' }),
    googleEvent('Declined', iso('13:00'), iso('14:00'), rsvp('declined')),
    googleEvent('Maybe', iso('14:00'), iso('15:00'), rsvp('tentative')),
    googleEvent('Doctor', iso('15:00'), iso('16:00'), { visibility: 'private' }),
    { iCalUID: 'b', start: { dateTime: iso('16:00') }, end: { dateTime: iso('17:00') } },
  );
  await connect();
  expect(titles()).toEqual(['Design review', 'Maybe', 'Doctor', 'Untitled event']);
  expect(eventsOn(db, DAY).find(e => e.title === 'Doctor')!.private).toBe(true);
  // Guests, places, and descriptions are never asked for.
  expect(google.queries.at(-1)!.get('fields')).not.toMatch(/location|description|email|displayName/);
});

test('a changed calendar replaces what was read, across pages', async () => {
  google.pageSize = 1;
  mine().push(googleEvent('Lunch talk', iso('12:00'), iso('13:00')));
  await connect();
  expect(titles()).toEqual(['Design review', 'Lunch talk']);
  mine().splice(0, 2, googleEvent('Design review', iso('14:00'), iso('15:00')));
  await later(0);
  expect(eventsOn(db, DAY)).toMatchObject([{ title: 'Design review', start: at('14:00') }]);
  // Not again until five minutes have passed.
  mine().length = 0;
  await later(4);
  expect(titles()).toHaveLength(1);
  await later(5);
  expect(titles()).toEqual([]);
});

test('an event belongs to the work day it starts in, and stops with it', async () => {
  mine().splice(0, 1, googleEvent('Overnight', iso('02:00', '2026-01-13'), iso('09:00', '2026-01-13')));
  await connect();
  expect(titles()).toEqual([]);
  expect(eventsOn(db, '2026-01-12')).toMatchObject([{ end: at('06:00') }]);
});

test('an event on two accounts counts once, and private wins', async () => {
  const other = 'work@example.com';
  google.accounts[other] = {
    calendars: [{ id: other, summary: other, primary: true }],
    events: { [other]: [googleEvent('Design review', iso('10:00'), iso('11:00'), { visibility: 'private' })] },
  };
  await connect();
  google.consent = { email: other };
  await connect();
  expect(readAccounts(db).map(a => a.email)).toEqual([ME, other]);
  expect(eventsOn(db, DAY)).toMatchObject([{ title: 'Design review', private: true }]);
});

test('without both permissions, nothing is connected', async () => {
  google.consent.scope = 'https://www.googleapis.com/auth/calendar.calendarlist.readonly';
  expect(await connect()).toBe(false);
  expect(readAccounts(db)).toEqual([]);
});

test('the token is not in the database as it is', async () => {
  await connect();
  const [token] = [...google.tokens.keys()];
  expect(db.select().from(schema.calendarAccount).get()!.token).not.toContain(token!);
  const { seal } = sealWith('a'.repeat(32), 'test');
  expect(() => sealWith('b'.repeat(32), 'test').open(seal('x'))).toThrow();
});

test('a lost permission is said at once, and connecting again fixes it', async () => {
  await connect();
  google.tokens.clear();
  // The short-lived access token is refused first. The next read finds out why.
  await later(5);
  await later(10);
  expect(readAccounts(db)[0]!.problem).toContain('Connect the account again');
  expect(titles()).toEqual(['Design review']);
  await connect();
  expect(readAccounts(db)).toMatchObject([{ problem: null }]);
});

test('an outage is only said once it lasts, and passes by itself', async () => {
  await connect();
  google.down = 503;
  await later(10);
  expect(readAccounts(db)[0]!.problem).toBeNull();
  await later(35);
  expect(readAccounts(db)[0]!.problem).toContain('503');
  google.down = null;
  await later(40);
  expect(readAccounts(db)[0]!.problem).toBeNull();
});

test('disconnecting gives up access and forgets the events', async () => {
  await connect();
  await calendars.disconnect(ME);
  expect(google.tokens.size).toBe(0);
  expect(readAccounts(db)).toEqual([]);
  expect(titles()).toEqual([]);

  await connect();
  google.down = 500;
  await expect(calendars.disconnect(ME)).rejects.toThrow("didn't confirm");
  expect(readAccounts(db)).toEqual([]);
});
