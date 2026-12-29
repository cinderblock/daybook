import { and, asc, desc, eq, gt, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';

import { eventsOn } from './calendars.ts';
import { capturesOn } from './captures.ts';
import { type Db, schema } from './db/index.ts';
import { NoteIn, jotsOn, markSorted, receiveNotes } from './jots.ts';
import { MealIn, type MealsAnswer, receiveMeals } from './meals.ts';
import { withJobs } from './sorting.ts';
import { workDateOf } from './time.ts';
import { Refused } from './refused.ts';
import { type Timeline, type WorkoutIn, buildTimeline } from './timeline.ts';
import type { Timesheet } from './timesheet/types.ts';

const { answer, day, line, span, workout } = schema;

const hours = z.number().min(0).max(24).multipleOf(0.25);
const instant = z.iso.datetime({ offset: true }).transform(s => new Date(s));

/** What a publisher sends for one day. It replaces that day's evidence. */
export const Evidence = z.object({
  spans: z
    .array(
      z
        .object({
          kind: z.enum(['activity', 'place', 'travel']),
          start: instant,
          end: instant,
          label: z.string().trim().min(1).max(200),
          job: z.string().min(1).max(300).nullable().default(null),
          workplace: z.boolean().default(false),
        })
        .refine(s => s.end >= s.start, 'a span ends before it starts'),
    )
    .max(5000),
  lines: z
    .array(
      z.object({
        job: z.string().min(1).max(300),
        hours: hours.min(0.25),
        note: z.string().max(1000),
        /** The ids to send it under, when the publisher might also send it: the same ids can't count twice. */
        id: z.uuid().default(() => crypto.randomUUID()),
        opId: z.uuid().default(() => crypto.randomUUID()),
      }),
    )
    .max(100)
    .refine(l => new Set(l.map(x => x.job)).size === l.length, 'one line per job'),
  /** From receipts. Sending one again corrects it, unless it was changed or removed here. Duplicates aren't added. */
  meals: z.array(MealIn).max(50).default([]),
  /** Written somewhere else, still to be sorted. */
  notes: z.array(NoteIn).max(100).default([]),
  /** Ids of notes that were unsorted, and that `spans` and `lines` now account for. */
  sorted: z.array(z.uuid()).max(100).default([]),
  warnings: z.array(z.string().max(500)).max(50).default([]),
  /** For a day still under way: everything up to here is in `spans`. Nudges need it. */
  coveredTo: instant.nullable().default(null),
});
export type Evidence = z.infer<typeof Evidence>;

/** Take in a day. Answers, sent lines and lines changed by hand are kept. Returns what became of meals it didn't take in. */
export function publishDay(db: Db, workDate: string, evidence: Evidence, timezone: string): MealsAnswer {
  for (const s of evidence.spans) {
    if (workDateOf(s.start.getTime(), timezone) !== workDate) {
      throw new RangeError(`"${s.label}" starts ${s.start.toISOString()}, which isn't in the work day ${workDate}`);
    }
  }
  return db.transaction(tx => {
    const row = { receivedAt: new Date(), warnings: evidence.warnings, coveredTo: evidence.coveredTo };
    tx.insert(day)
      .values({ workDate, ...row })
      .onConflictDoUpdate({ target: day.workDate, set: row })
      .run();
    tx.delete(span).where(eq(span.workDate, workDate)).run();
    if (evidence.spans.length > 0) {
      tx.insert(span)
        .values(evidence.spans.map(({ start, end, ...s }) => ({ workDate, startAt: start, endAt: end, ...s })))
        .run();
    }
    const mealsAnswer = receiveMeals(tx as unknown as Db, workDate, evidence.meals, timezone);
    receiveNotes(tx as unknown as Db, workDate, evidence.notes, timezone);
    markSorted(tx as unknown as Db, workDate, evidence.sorted, Date.now());
    const untouched = and(eq(line.workDate, workDate), isNull(line.sentAt), eq(line.edited, false));
    const wanted = new Map(evidence.lines.map(l => [l.job, l]));
    for (const old of tx.select().from(line).where(untouched).all()) {
      const next = wanted.get(old.job);
      // Without new evidence the line may still carry an answer; the total drops to that.
      const set = next ? { hours: next.hours, note: next.note } : { hours: 0, note: '' };
      tx.update(line).set(set).where(eq(line.id, old.id)).run();
    }
    for (const l of evidence.lines) {
      tx.insert(line)
        .values({ workDate, ...l })
        .onConflictDoNothing({ target: [line.workDate, line.job] })
        .run();
    }
    return mealsAnswer;
  });
}

export interface LineView {
  id: string;
  job: string;
  /** Evidence plus answers. */
  hours: number;
  /** How much of that came from answers. */
  answered: number;
  note: string;
  sent: boolean;
  problem: string | null;
}
export interface DayView {
  workDate: string;
  previous: string | null;
  next: string | null;
  warnings: string[];
  /** Still arriving, so its activity hasn't been matched to jobs yet. */
  live: boolean;
  timeline: Timeline | null;
  answers: { id: string; start: number; end: number; job: string | null; hours: number; note: string }[];
  lines: LineView[];
}

export const latestDay = (db: Db): string | null =>
  db.select({ d: day.workDate }).from(day).orderBy(desc(day.workDate)).limit(1).get()?.d ?? null;

export function readDay(db: Db, workDate: string, now = Date.now()): DayView | null {
  const row = db.select().from(day).where(eq(day.workDate, workDate)).get();
  if (!row) return null;
  const answers = db
    .select()
    .from(answer)
    .where(eq(answer.workDate, workDate))
    .orderBy(asc(answer.startAt))
    .all()
    .map(a => ({
      id: a.id,
      start: a.startAt.getTime(),
      end: a.endAt.getTime(),
      job: a.job,
      hours: a.hours,
      note: a.note,
    }));
  const spans = db.select().from(span).where(eq(span.workDate, workDate)).all();
  const lines = db
    .select()
    .from(line)
    .where(eq(line.workDate, workDate))
    .orderBy(asc(line.job))
    .all()
    .map((l): LineView => {
      const mine = answers.filter(a => a.job === l.job);
      const answered = mine.reduce((sum, a) => sum + a.hours, 0);
      const notes = [l.note, ...mine.map(a => a.note)].filter(Boolean);
      return {
        id: l.id,
        job: l.job,
        hours: l.hours + answered,
        answered,
        note: notes.join('; '),
        sent: l.sentAt !== null,
        problem: l.problem,
      };
    })
    .filter(l => l.hours > 0 || l.sent);
  return {
    workDate,
    previous:
      db
        .select({ d: day.workDate })
        .from(day)
        .where(lt(day.workDate, workDate))
        .orderBy(desc(day.workDate))
        .limit(1)
        .get()?.d ?? null,
    next:
      db
        .select({ d: day.workDate })
        .from(day)
        .where(gt(day.workDate, workDate))
        .orderBy(asc(day.workDate))
        .limit(1)
        .get()?.d ?? null,
    warnings: row.warnings,
    live: row.coveredTo !== null,
    timeline: buildTimeline(
      (row.coveredTo ? withJobs(db, workDate, spans) : spans).map(s => ({
        ...s,
        start: s.startAt.getTime(),
        end: s.endAt.getTime(),
      })),
      answers,
      eventsOn(db, workDate),
      now,
      capturesOn(db, workDate),
      jotsOn(db, workDate),
      workoutsOn(db, workDate),
    ),
    answers,
    lines,
  };
}

const workoutsOn = (db: Db, workDate: string): WorkoutIn[] =>
  db
    .select()
    .from(workout)
    .where(eq(workout.workDate, workDate))
    .all()
    .map(({ id, startAt, endAt, what }) => ({ id, start: startAt.getTime(), end: endAt.getTime(), what }));

/** The closest day on one side of this one that still has a gap to fill. */
export function nearestGap(db: Db, workDate: string, toward: 'earlier' | 'later', now = Date.now()): string | null {
  const earlier = toward === 'earlier';
  // Only time at a workplace can be a gap.
  const days = db
    .selectDistinct({ d: span.workDate })
    .from(span)
    .where(and(eq(span.workplace, true), (earlier ? lt : gt)(span.workDate, workDate)))
    .orderBy((earlier ? desc : asc)(span.workDate))
    .all();
  return days.find(({ d }) => readDay(db, d, now)?.timeline?.marks.some(m => m.kind === 'gap'))?.d ?? null;
}

/** Finished days before this one with hours still to send, the oldest first. One still arriving hasn't been reviewed. */
export function unsentDays(db: Db, before: string): string[] {
  const days = db
    .selectDistinct({ d: line.workDate })
    .from(line)
    .innerJoin(day, eq(day.workDate, line.workDate))
    .where(and(lt(line.workDate, before), isNull(line.sentAt), isNull(day.coveredTo)))
    .orderBy(asc(line.workDate))
    .all();
  // A line can be down to no hours, with nothing left to send.
  return days.map(({ d }) => d).filter(d => readDay(db, d)?.lines.some(l => !l.sent));
}

const sentAlready = () => new Refused('That job is already in LibreHours for this day. Change it there.');
export const isSent = (db: Db, workDate: string, job: string | null) =>
  job !== null &&
  !!db
    .select()
    .from(line)
    .where(and(eq(line.workDate, workDate), eq(line.job, job)))
    .get()?.sentAt;

export const AnswerForm = z.object({
  start: z.coerce.number().int(),
  end: z.coerce.number().int(),
  /** Empty: not work. */
  job: z.string().max(300),
  hours: z.coerce.number().pipe(hours),
  note: z.string().trim().max(500),
});

/** Say what a gap was. Answering the same gap again replaces the first answer. */
export function answerGap(db: Db, workDate: string, form: z.infer<typeof AnswerForm>): void {
  if (form.end <= form.start) throw new Refused('That gap ends before it starts.');
  const job = form.job || null;
  if (job && form.hours === 0) throw new Refused('Give it some time, or mark it as not work.');
  const at = and(eq(answer.workDate, workDate), eq(answer.startAt, new Date(form.start)));
  db.transaction(tx => {
    const old = tx.select().from(answer).where(at).get();
    if (isSent(tx as unknown as Db, workDate, job) || isSent(tx as unknown as Db, workDate, old?.job ?? null)) {
      throw sentAlready();
    }
    const set = { endAt: new Date(form.end), job, hours: job ? form.hours : 0, note: form.note };
    tx.insert(answer)
      .values({ id: crypto.randomUUID(), workDate, startAt: new Date(form.start), ...set })
      .onConflictDoUpdate({ target: [answer.workDate, answer.startAt], set })
      .run();
    if (job) {
      tx.insert(line)
        .values({ id: crypto.randomUUID(), opId: crypto.randomUUID(), workDate, job, hours: 0, note: '' })
        .onConflictDoNothing()
        .run();
    }
  });
}

export function clearAnswer(db: Db, workDate: string, start: number): void {
  const at = and(eq(answer.workDate, workDate), eq(answer.startAt, new Date(start)));
  const old = db.select().from(answer).where(at).get();
  if (!old) return;
  if (isSent(db, workDate, old.job)) throw sentAlready();
  db.delete(answer).where(at).run();
}

export const LineForm = z.object({
  id: z.string(),
  hours: z.coerce.number().pipe(hours),
  note: z.string().trim().max(1000),
});

/** Set a line's total and note by hand. Answers stay on the timeline, and their share is taken off the base. */
export function editLine(db: Db, workDate: string, form: z.infer<typeof LineForm>): void {
  const view = readDay(db, workDate)?.lines.find(l => l.id === form.id);
  if (!view) throw new Refused('That line is gone. Reload the day.');
  if (view.sent) throw sentAlready();
  if (form.hours < view.answered) {
    throw new Refused(`You answered ${view.answered} h of gaps with this job. Change those answers to go lower.`);
  }
  const answers = db
    .select()
    .from(answer)
    .where(and(eq(answer.workDate, workDate), eq(answer.job, view.job)))
    .all();
  db.transaction(tx => {
    // The typed note is the whole note, so the answers' own words have moved into it.
    for (const a of answers) tx.update(answer).set({ note: '' }).where(eq(answer.id, a.id)).run();
    tx.update(line)
      .set({ hours: form.hours - view.answered, note: form.note, edited: true, problem: null })
      .where(eq(line.id, form.id))
      .run();
  });
}

/** Send every unsent line. Returns how many are in and how many were left out. */
export async function sendDay(db: Db, timesheet: Timesheet, workDate: string): Promise<{ sent: number; left: number }> {
  const lines = readDay(db, workDate)?.lines.filter(l => !l.sent) ?? [];
  if (lines.length === 0) throw new Refused('Nothing here is waiting to be sent.');
  const ids = new Map(
    db
      .select()
      .from(line)
      .where(eq(line.workDate, workDate))
      .all()
      .map(l => [l.id, l.opId]),
  );
  const results = await timesheet.send(
    workDate,
    lines.map(l => ({ id: l.id, opId: ids.get(l.id)!, job: l.job, hours: l.hours, note: l.note })),
  );
  const now = new Date();
  for (const r of results) {
    db.update(line)
      .set(r.problem ? { problem: r.problem } : { problem: null, sentAt: now })
      .where(eq(line.id, r.id))
      .run();
  }
  const sent = results.filter(r => !r.problem).length;
  return { sent, left: results.length - sent };
}
