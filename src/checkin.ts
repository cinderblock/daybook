import { type SQL, and, desc, eq, gt, isNotNull, lt, lte } from 'drizzle-orm';

import { eventsOn } from './calendars.ts';
import { answerGap, clearAnswer, isSent } from './days.ts';
import { type Db, schema } from './db/index.ts';
import { type Moment, quietSince } from './nudge.ts';
import { Refused } from './refused.ts';
import { withJobs } from './sorting.ts';
import { MINUTE, workDateOf } from './time.ts';
import { MIN_GAP, quarterHours } from './timeline.ts';

const { answer, day, line, span } = schema;
const LONGEST = 12 * 60 * MINUTE;
const RECENT_JOBS = 6;

export interface CheckIn {
  start: number;
  end: number;
  /** Null: not work. */
  job: string | null;
  note: string;
}

/** What's known about the work day that `now` falls in. */
export function momentAt(db: Db, now: number, timezone: string): Moment {
  const workDate = workDateOf(now, timezone);
  const timed = <T extends { startAt: Date; endAt: Date }>(s: T) => ({
    ...s,
    start: s.startAt.getTime(),
    end: s.endAt.getTime(),
  });
  return {
    spans: withJobs(db, workDate, db.select().from(span).where(eq(span.workDate, workDate)).all().map(timed)),
    answers: db.select().from(answer).where(eq(answer.workDate, workDate)).all().map(timed),
    events: eventsOn(db, workDate),
    coveredTo: db.select().from(day).where(eq(day.workDate, workDate)).get()?.coveredTo?.getTime() ?? null,
    now,
  };
}

/** Say what you're doing: from `start` until now, or until a time still to come. */
export function checkIn(db: Db, { start, end, job, note }: CheckIn, now: number, timezone: string): void {
  const workDate = workDateOf(start, timezone);
  if (start > now || end <= start) throw new Refused('That ends before it starts. Reload and try again.');
  if (end - now > LONGEST) throw new Refused('That is more than 12 hours away.');
  if (workDateOf(now, timezone) !== workDate) throw new Refused('That started on an earlier day. Fill it in there.');
  if (workDateOf(end - 1, timezone) !== workDate) throw new Refused('That runs past 6 AM, when the next day starts.');
  db.transaction(t => {
    const tx = t as unknown as Db;
    // Something new takes over from whatever was still running.
    const at = new Date(start);
    endAnswer(tx, and(lt(answer.startAt, at), gt(answer.endAt, at)), start);
    saveBlock(tx, workDate, { start, end, job, note }, now);
  });
}

/** Keep one block of time, even on a day nothing has reported yet. One that isn't over is a plan. */
export function saveBlock(tx: Db, workDate: string, { start, end, job, note }: CheckIn, now: number): void {
  tx.insert(day)
    .values({ workDate, receivedAt: new Date(now), warnings: [] })
    .onConflictDoNothing()
    .run();
  answerGap(tx, workDate, { start, end, job: job ?? '', hours: job ? quarterHours(end - start) : 0, note });
  tx.update(answer)
    .set({ planned: end > now })
    .where(and(eq(answer.workDate, workDate), eq(answer.startAt, new Date(start))))
    .run();
}

const runningAt = (now: number) => and(lte(answer.startAt, new Date(now)), gt(answer.endAt, new Date(now)));

export const activePlan = (db: Db, now: number) => db.select().from(answer).where(runningAt(now)).get() ?? null;

/** Done early: the plan ends now, and its hours shrink to match. */
export const endPlan = (db: Db, now: number): void => endAnswer(db, runningAt(now), now);

function endAnswer(db: Db, which: SQL | undefined, at: number): void {
  const old = db.select().from(answer).where(which).get();
  if (!old) return;
  if (isSent(db, old.workDate, old.job)) throw new Refused('That job is already in LibreHours for this day.');
  const length = at - old.startAt.getTime();
  if (length < MINUTE) return clearAnswer(db, old.workDate, old.startAt.getTime());
  db.update(answer)
    .set({ endAt: new Date(at), planned: false, hours: old.job ? quarterHours(length) : 0 })
    .where(eq(answer.id, old.id))
    .run();
}

/** Jobs to offer first: today's, the latest first, then others used lately. */
export function likelyJobs(db: Db, { spans, answers, now }: Moment): string[] {
  const today = [...spans, ...answers].filter(s => s.start <= now).sort((a, b) => b.end - a.end);
  return [...new Set([...today.flatMap(s => s.job ?? []), ...recentJobs(db)])].slice(0, RECENT_JOBS);
}

/** Jobs used lately, the latest answer first. */
export function recentJobs(db: Db): string[] {
  const answered = db
    .select({ job: answer.job })
    .from(answer)
    .where(isNotNull(answer.job))
    .orderBy(desc(answer.startAt))
    .limit(50)
    .all();
  const lines = db.select({ job: line.job }).from(line).orderBy(desc(line.workDate), desc(line.hours)).limit(50).all();
  return [...new Set([...answered, ...lines].map(x => x.job!))].slice(0, RECENT_JOBS);
}

/** Where a quiet stretch worth offering to fill began, if there is one. */
export function quietNow(moment: Moment): number | null {
  // An event explains the quiet, but it still has to be filled in.
  const since = quietSince({ ...moment, events: [] });
  return since !== null && moment.now - since >= MIN_GAP ? since : null;
}
