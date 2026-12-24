import { afterEach, beforeEach, expect, test } from 'bun:test';

import { Claude } from './assistant/claude.ts';
import { activePlan } from './checkin.ts';
import { Evidence, publishDay, readDay } from './days.ts';
import { type Db, openDb, schema } from './db/index.ts';
import { addBlock, proposeFill } from './fill.ts';
import { FakeClaude } from './testing/fake-claude.ts';
import { atClock, clock24 } from './time.ts';

const TZ = 'America/Los_Angeles';
const DAY = '2026-01-13';
const WIDGET = 'Acme:Widget';
const TOOLS = 'Internal:Tools';
const iso = (hhmm: string) => `${DAY}T${hhmm}:00-08:00`;
const at = (hhmm: string) => Date.parse(iso(hhmm));

let db: Db;
let fake: FakeClaude;
let claude: Claude;
beforeEach(() => {
  db = openDb(':memory:');
  fake = new FakeClaude();
  claude = new Claude(fake.key, fake.url);
  const spans = [
    { kind: 'place', start: iso('09:00'), end: iso('16:00'), label: 'Office', workplace: true },
    { kind: 'activity', start: iso('09:00'), end: iso('12:00'), label: 'assembly', job: WIDGET },
    { kind: 'activity', start: iso('14:00'), end: iso('14:20'), label: 'assembly', job: WIDGET },
    { kind: 'activity', start: iso('14:10'), end: iso('14:30'), label: 'drawings', job: WIDGET },
    { kind: 'activity', start: iso('14:30'), end: iso('15:00'), label: 'music' },
  ];
  publishDay(db, DAY, Evidence.parse({ spans, lines: [] }), TZ);
});
afterEach(() => fake.stop());

const block = (start: string, end: string, job: number | null = null, note = '') => ({ start, end, job, note });
const propose = (reply: unknown, now = at('23:00')) => {
  fake.next.push({ reply });
  const request = { workDate: DAY, words: 'lunch till 1:30, then the printer', jobs: [TOOLS, WIDGET] };
  return proposeFill(db, claude, request, now, TZ);
};

test('words become blocks, which change nothing until they are added', async () => {
  const { blocks, question } = await propose({
    blocks: [block('12:00', '13:30', null, 'Lunch'), block('13:30', '15:00', 1, 'Fixed the printer')],
    question: null,
  });
  expect(question).toBeNull();
  expect(blocks).toEqual([
    { start: at('12:00'), end: at('13:30'), job: null, note: 'Lunch', recorded: 0 },
    // Two overlapping stretches of work count once, and what wasn't work doesn't count.
    { start: at('13:30'), end: at('15:00'), job: TOOLS, note: 'Fixed the printer', recorded: 30 },
  ]);
  expect(readDay(db, DAY)!.answers).toEqual([]);

  for (const b of blocks) addBlock(db, DAY, b, at('23:00'), TZ);
  expect(readDay(db, DAY)!.lines).toMatchObject([{ job: TOOLS, hours: 1.5, note: 'Fixed the printer' }]);
  expect(readDay(db, DAY)!.timeline!.marks.map(m => m.text)).toContain('Not work: Lunch');
});

test('it is told the day, the gaps, the jobs, and the words', async () => {
  await propose({ blocks: [], question: 'Which job?' });
  expect(fake.lastText).toContain('Date: Tuesday, 2026-01-13. Now: 23:00');
  expect(fake.lastText).toContain('1. Internal:Tools\n2. Acme:Widget');
  expect(fake.lastText).toContain('09:00-16:00 At: Office');
  expect(fake.lastText).toContain('12:00-14:00 Gap: nothing recorded');
  expect(fake.lastText).toEndWith('They wrote:\nlunch till 1:30, then the printer');
});

test('it is told what was on the calendar, except private events', async () => {
  const { calendar, calendarAccount, calendarEvent } = schema;
  db.insert(calendarAccount).values({ email: 'me@example.com', token: '' }).run();
  db.insert(calendar).values({ id: 1, account: 'me@example.com', sourceId: 'a', name: 'a' }).run();
  const event = (title: string, hidden: boolean) => ({
    calendarId: 1,
    uid: title,
    title,
    private: hidden,
    workDate: DAY,
    startAt: new Date(at('12:30')),
    endAt: new Date(at('13:30')),
  });
  db.insert(calendarEvent)
    .values([event('Design review', false), event('Doctor', true)])
    .run();
  await propose({ blocks: [], question: null });
  expect(fake.lastText).toContain('12:30-13:30 On the calendar: Design review');
  expect(fake.lastText).not.toContain('Doctor');
});

test('nothing already filled in is replaced', async () => {
  addBlock(db, DAY, { start: at('12:00'), end: at('13:00'), job: null, note: '' }, at('23:00'), TZ);
  const again = { start: at('12:30'), end: at('13:30'), job: TOOLS, note: '' };
  expect(() => addBlock(db, DAY, again, at('23:00'), TZ)).toThrow('already filled in 12:00–1:00 PM');
  addBlock(db, DAY, { ...again, start: at('13:00') }, at('23:00'), TZ);
  expect(readDay(db, DAY)!.answers).toHaveLength(2);
});

test('a block that is not over yet is a plan', () => {
  addBlock(db, DAY, { start: at('12:00'), end: at('15:00'), job: null, note: 'Offline' }, at('13:00'), TZ);
  expect(activePlan(db, at('13:00'))).toMatchObject({ planned: true, note: 'Offline' });
});

test('times past midnight stay in the day, and 06:00 can end it', async () => {
  const { blocks } = await propose({ blocks: [block('23:30', '01:00'), block('01:00', '06:00')], question: null });
  expect(blocks.map(b => b.end - b.start)).toEqual([90 * 60_000, 300 * 60_000]);
  addBlock(db, DAY, blocks[1]!, at('23:00'), TZ);
  expect(() => addBlock(db, '2026-01-14', blocks[0]!, at('23:00'), TZ)).toThrow('6 AM to 6 AM');
  // The clocks go forward at 2 AM on 2026-03-08.
  expect(atClock('2026-03-07', '05:59', TZ)! - atClock('2026-03-07', '23:59', TZ)!).toBe(5 * 3_600_000);
  expect(clock24(at('09:05'), TZ)).toBe('09:05');
});

test('a reply that makes no sense is refused, not repaired', async () => {
  const bad = (reply: unknown) => expect(propose(reply)).rejects.toThrow();
  await bad({ blocks: [block('14:00', '13:00')], question: null });
  await bad({ blocks: [block('2pm', '15:00')], question: null });
  await bad({ blocks: [block('12:00', '13:00', 3)], question: null });
  await bad({ nothing: true });
});

test('a refusal, a cut-off reply, and an error are said in plain words', async () => {
  const ask = () => claude.fill({ words: 'x', workDate: DAY, now: null, known: [], jobs: [] });
  fake.next.push({ raw: { stop_reason: 'refusal', content: [] } });
  await expect(ask()).rejects.toThrow('declined');
  fake.next.push({ raw: { stop_reason: 'schema_enforcement_failed', content: [] } });
  await expect(ask()).rejects.toThrow("didn't come out right");
  fake.next.push({ status: 400 });
  await expect(ask()).rejects.toThrow('The test asked for this error');
  const wrong = new Claude('wrong', fake.url);
  await expect(wrong.fill({ words: 'x', workDate: DAY, now: null, known: [], jobs: [] })).rejects.toThrow('API key');
});

test('after a fallback, the last text is the answer', async () => {
  const text = (t: string) => ({ type: 'text', text: t });
  const done = JSON.stringify({ blocks: [], question: 'When?' });
  fake.next.push({ raw: { content: [text('{"blocks": ['), { type: 'fallback' }, text(done)] } });
  expect(await claude.fill({ words: 'x', workDate: DAY, now: null, known: [], jobs: [] })).toMatchObject({
    question: 'When?',
  });
});
