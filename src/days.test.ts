import { afterEach, beforeEach, expect, test } from 'bun:test';

import { type Db, openDb } from './db/index.ts';
import {
  Evidence,
  answerGap,
  clearAnswer,
  editLine,
  nearestGap,
  publishDay,
  readDay,
  sendChanges,
  sendDay,
  unsentDays,
} from './days.ts';
import { createSecret, isLiveSecret, spendSecret } from './secrets.ts';
import { FakeLibreHours } from './testing/fake-librehours.ts';
import { formatRange, workDateOf } from './time.ts';
import { LibreHours } from './timesheet/librehours.ts';

const DAY = '2026-01-13';
const TZ = 'America/Los_Angeles';
const WIDGET = 'Acme:Widget';
const ADMIN = 'Internal:Administrative Work';
const at = (hhmm: string) => `2026-01-13T${hhmm}:00-08:00`;
const evidence = (lines = [{ job: WIDGET, hours: 1.75, note: 'Assembly' }]) =>
  Evidence.parse({
    spans: [
      { kind: 'place', start: at('13:00'), end: at('16:00'), label: 'Office', workplace: true },
      { kind: 'activity', start: at('13:00'), end: at('15:00'), label: 'assembly', job: WIDGET },
    ],
    lines,
  });
const gap = (job: string, hours = 1) => ({
  start: Date.parse(at('15:00')),
  end: Date.parse(at('16:00')),
  job,
  hours,
  note: 'Bench test',
});

let db: Db;
let fake: FakeLibreHours;
let sheet: LibreHours;
beforeEach(() => {
  db = openDb(':memory:');
  fake = new FakeLibreHours();
  sheet = new LibreHours(fake.url, fake.token);
  publishDay(db, DAY, evidence(), TZ);
});
afterEach(() => fake.stop());
const line = (job: string) => readDay(db, DAY)!.lines.find(l => l.job === job);

test('an answer adds to its job, moves when changed, and goes when cleared', () => {
  answerGap(db, DAY, gap(WIDGET));
  expect(line(WIDGET)).toMatchObject({ hours: 2.75, answered: 1, note: 'Assembly; Bench test' });
  answerGap(db, DAY, gap(ADMIN, 0.5));
  expect(line(WIDGET)!.hours).toBe(1.75);
  expect(line(ADMIN)!.hours).toBe(0.5);
  clearAnswer(db, DAY, gap('').start);
  expect(line(ADMIN)).toBeUndefined();
});

test('the nearest gap skips days that are filled in', () => {
  const on = (date: string) =>
    Evidence.parse(JSON.parse(JSON.stringify({ ...evidence(), lines: [] }).replaceAll(DAY, date)));
  publishDay(db, '2026-01-10', on('2026-01-10'), TZ);
  publishDay(db, '2026-01-14', Evidence.parse({ spans: [], lines: [] }), TZ);
  expect(nearestGap(db, '2026-01-14', 'earlier')).toBe(DAY);
  answerGap(db, DAY, gap(''));
  expect(nearestGap(db, '2026-01-14', 'earlier')).toBe('2026-01-10');
  expect(nearestGap(db, '2026-01-10', 'later')).toBeNull();
});

test('new evidence keeps answers and hand edits', () => {
  answerGap(db, DAY, gap(ADMIN));
  editLine(db, DAY, { id: line(WIDGET)!.id, hours: 3, note: 'Mine' });
  publishDay(db, DAY, evidence([{ job: WIDGET, hours: 0.5, note: 'New' }]), TZ);
  expect(line(WIDGET)).toMatchObject({ hours: 3, note: 'Mine' });
  expect(line(ADMIN)!.hours).toBe(1);
});

test('editing a line with answers keeps its total and note exact', () => {
  answerGap(db, DAY, gap(WIDGET));
  editLine(db, DAY, { id: line(WIDGET)!.id, hours: 2, note: 'All of it' });
  expect(line(WIDGET)).toMatchObject({ hours: 2, note: 'All of it' });
  expect(() => editLine(db, DAY, { id: line(WIDGET)!.id, hours: 0.5, note: '' })).toThrow('answered 1 h');
});

/** A line someone made in LibreHours. */
const theirs = (id: string, durationSeconds: number, note = 'Typed there') =>
  fake.entries.push({ id, jobId: 'job-widget', durationSeconds, note, status: 'draft', workDate: DAY });

test('sending adds drafts once', async () => {
  answerGap(db, DAY, gap(WIDGET));
  expect(await sendDay(db, sheet, DAY)).toEqual([
    { job: WIDGET, hours: 2.75, note: 'Assembly; Bench test', was: null, problem: null },
  ]);
  expect(fake.ops).toMatchObject([
    { type: 'entry.create', payload: { workDate: DAY, durationSeconds: 9900, note: 'Assembly; Bench test' } },
  ]);
  expect(await sendDay(db, sheet, DAY)).toEqual([]);
  expect(line(WIDGET)).toMatchObject({ added: true, sent: true });
});

test('changes before the first send wait for it', async () => {
  answerGap(db, DAY, gap(WIDGET));
  await sendChanges(db, sheet, DAY);
  expect(fake.ops).toEqual([]);
  expect(unsentDays(db, '2026-01-14')).toEqual([DAY]);
});

test('after a send, an answer, an edit, and new evidence correct the draft', async () => {
  await sendDay(db, sheet, DAY);
  answerGap(db, DAY, gap(WIDGET));
  expect(line(WIDGET)).toMatchObject({ added: true, sent: false });
  expect(unsentDays(db, '2026-01-14')).toEqual([DAY]);
  await sendChanges(db, sheet, DAY);
  expect(fake.entries).toMatchObject([{ durationSeconds: 9900, note: 'Assembly; Bench test' }]);
  expect(unsentDays(db, '2026-01-14')).toEqual([]);

  publishDay(db, DAY, evidence([{ job: WIDGET, hours: 2, note: 'More assembly' }]), TZ);
  expect(await sendDay(db, sheet, DAY)).toMatchObject([{ hours: 3, was: 2.75, problem: null }]);

  editLine(db, DAY, { id: line(WIDGET)!.id, hours: 1.5, note: 'Mine' });
  await sendChanges(db, sheet, DAY);
  expect(fake.entries).toMatchObject([{ durationSeconds: 5400, note: 'Mine' }]);
  expect(new Set(fake.ops.map(o => o.opId)).size).toBe(4);
});

test('after a send, a gap on another job adds a line', async () => {
  await sendDay(db, sheet, DAY);
  answerGap(db, DAY, gap(ADMIN));
  await sendChanges(db, sheet, DAY);
  expect(fake.entries).toMatchObject([{ jobId: 'job-widget' }, { jobId: 'job-admin', durationSeconds: 3600 }]);
});

test.each([
  ['changed there', () => (fake.entries[0]!.durationSeconds = 7200), 'changed in LibreHours, which has 2 h'],
  ['given another note there', () => (fake.entries[0]!.note = 'Theirs'), 'changed in LibreHours'],
  ['submitted', () => (fake.entries[0]!.status = 'submitted'), 'already submitted'],
  ['removed there', () => fake.entries.pop(), 'removed in LibreHours'],
])('a draft that was %s is left alone', async (_, change, problem) => {
  await sendDay(db, sheet, DAY);
  change();
  answerGap(db, DAY, gap(WIDGET));
  await sendChanges(db, sheet, DAY);
  expect(fake.ops).toHaveLength(1);
  expect(line(WIDGET)!.problem).toContain(problem);
  // It can only be put right there, so there's no use asking about it every day.
  expect(unsentDays(db, '2026-01-14')).toEqual([]);
});

test('a sent line with no hours left has to be removed there', async () => {
  await sendDay(db, sheet, DAY);
  editLine(db, DAY, { id: line(WIDGET)!.id, hours: 0, note: '' });
  await sendChanges(db, sheet, DAY);
  expect(line(WIDGET)!.problem).toContain('still has 1.75 h');
  expect(fake.ops).toHaveLength(1);
});

test('a change made while LibreHours is down is kept, and can be sent later', async () => {
  await sendDay(db, sheet, DAY);
  answerGap(db, DAY, gap(WIDGET));
  await sendChanges(db, new LibreHours(fake.url, 'wrong'), DAY);
  expect(line(WIDGET)).toMatchObject({ hours: 2.75, sent: false, problem: null });
  expect(await sendDay(db, sheet, DAY)).toMatchObject([{ was: 1.75, problem: null }]);
});

test('a line made in LibreHours is never changed', async () => {
  theirs('theirs', 3600);
  expect(await sendDay(db, sheet, DAY)).toMatchObject([{ was: null, problem: expect.any(String) }]);
  expect(fake.ops).toEqual([]);
  expect(line(WIDGET)!.problem).toContain('already has 1 h');
});

test('if the reply to a send is lost, sending again adds nothing', async () => {
  theirs(line(WIDGET)!.id, 6300, 'Assembly');
  expect(await sendDay(db, sheet, DAY)).toMatchObject([{ problem: null }]);
  expect(fake.ops).toEqual([]);
});

test('pending LibreHours notes become the hours', async () => {
  fake.notes.push({ id: 'n1', jobId: 'job-widget', text: 'Typed there', rolledIntoEntryId: null, settled: null });
  await sendDay(db, sheet, DAY);
  expect(fake.ops).toMatchObject([
    { type: 'rollup.commit', payload: { lines: [{ noteIds: ['n1'], note: 'Typed there; Assembly' }] } },
  ]);
});

test('an unknown job and a refusal are both reported on the line', async () => {
  publishDay(
    db,
    DAY,
    evidence([
      { job: 'Nobody:Nothing', hours: 1, note: '' },
      { job: WIDGET, hours: 1, note: '' },
    ]),
    TZ,
  );
  fake.refuse = 'Those hours are submitted.';
  expect((await sendDay(db, sheet, DAY)).filter(l => l.problem)).toHaveLength(2);
  expect(line('Nobody:Nothing')!.problem).toContain('no open job');
  expect(line(WIDGET)!.problem).toBe('Those hours are submitted.');
});

test('evidence from another work day is refused whole', () => {
  expect(() => publishDay(db, '2026-01-14', evidence(), TZ)).toThrow("isn't in the work day");
  expect(readDay(db, '2026-01-14')).toBeNull();
});

test('a setup secret works once, and never as another kind', () => {
  const s = createSecret(db, 'setup', 'x', 1);
  expect(isLiveSecret(db, 'ingest', s)).toBe(false);
  expect(spendSecret(db, 'setup', s)).toBe(true);
  expect(spendSecret(db, 'setup', s)).toBe(false);
  expect(isLiveSecret(db, 'setup', createSecret(db, 'setup', 'old', -1))).toBe(false);
});

test('late night belongs to the day before', () => {
  expect(workDateOf(Date.parse('2026-01-14T05:59:00-08:00'), TZ)).toBe(DAY);
  expect(workDateOf(Date.parse('2026-01-14T06:00:00-08:00'), TZ)).toBe('2026-01-14');
  expect(formatRange(Date.parse(at('14:05')), Date.parse(at('14:50')), TZ)).toBe('2:05–2:50 PM');
});
