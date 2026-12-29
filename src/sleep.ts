import { type SQL, and, eq, gt, gte, isNull, lt, lte } from 'drizzle-orm';
import { z } from 'zod';

import { type DayView, readDay } from './days.ts';
import { type Db, schema } from './db/index.ts';
import { Refused } from './refused.ts';
import { MINUTE, addDays, atClock, clock24, isClock } from './time.ts';
import { MIN_GAP } from './timeline.ts';
import { LABELS, type Label, showDay } from './views.ts';

const { answer, capture, meal, measuredNight, sleep, span, workout } = schema;

/** One night per day: the one it began with. It stays in Daybook: hours are all that ever leaves. */

const HOUR = 60 * MINUTE;
/** Quiet outside these isn't offered as a night's sleep. */
const SHORTEST_GUESS = 3 * HOUR;
const LONGEST_GUESS = 12 * HOUR;
/** Longer than this is a slip of AM for PM. */
const LONGEST = 16 * HOUR;
const RECENT = 7;

export interface Stretch {
  start: number;
  end: number;
}

export interface Night {
  /** What was saved by hand, or else what was measured. */
  sleep: Stretch | null;
  /** `sleep` was saved by hand. */
  saved: boolean;
  /** Something measured this night, even if other times were saved. */
  measured: { detail: string | null } | null;
  /** With neither: the quiet stretch it probably was. */
  guess: Stretch | null;
  /** From the end of the last day's timeline to the start of this one's, which isn't to scale. */
  parts: (Stretch & { kind: 'skipped' | 'sleep' })[];
  /** Local HH:MM to start editing from. */
  times: { start: string; end: string };
  /** Over the nights known in the week up to this one. */
  recent: { nights: number; average: number } | null;
}

/** The moment a calendar date's clock shows "HH:MM". `atClock` puts the hours before 6 AM on the next one. */
const onDate = (date: string, hhmm: string, timezone: string): number =>
  atClock(hhmm < '06:00' ? addDays(date, -1) : date, hhmm, timezone)!;

/**
 * The quiet that covers most of the night, when it's long enough to have been sleep. It needs something recorded on
 * both sides: without that, there's no telling quiet from a hole in the evidence.
 */
export function guessSleep(awake: Stretch[], night: Stretch): Stretch | null {
  let best: Stretch | null = null;
  let most = 0;
  let from: number | null = null;
  for (const s of awake.toSorted((a, b) => a.start - b.start)) {
    if (from !== null && s.start - from >= SHORTEST_GUESS && s.start - from <= LONGEST_GUESS) {
      const covered = Math.min(s.start, night.end) - Math.max(from, night.start);
      if (covered > most) {
        most = covered;
        best = { start: from, end: s.start };
      }
    }
    from = Math.max(from ?? s.end, s.end);
  }
  return best;
}

const timed = (s: { startAt: Date; endAt: Date }): Stretch => ({ start: s.startAt.getTime(), end: s.endAt.getTime() });

/** Every night known, each once: as saved by hand, or else as measured. */
function knownNights(db: Db, among: (table: typeof sleep | typeof measuredNight) => SQL | undefined): Stretch[] {
  const saved = db.select().from(sleep).where(among(sleep)).all();
  const measured = db
    .select({ startAt: measuredNight.startAt, endAt: measuredNight.endAt })
    .from(measuredNight)
    .leftJoin(sleep, eq(sleep.workDate, measuredNight.workDate))
    .where(and(isNull(sleep.workDate), among(measuredNight)))
    .all();
  return [...saved, ...measured].map(timed);
}

/** Everything in the day before and this one that someone was awake for. Being somewhere isn't enough, except work. */
function awakeAround(db: Db, workDate: string, now: number, timezone: string): Stretch[] {
  const before = addDays(workDate, -1);
  const spans = db
    .select()
    .from(span)
    .where(and(gte(span.workDate, before), lte(span.workDate, workDate)))
    .all();
  const answers = db
    .select()
    .from(answer)
    .where(and(gte(answer.workDate, before), lte(answer.workDate, workDate)))
    .all();
  const meals = db
    .select()
    .from(meal)
    .where(and(gte(meal.workDate, before), lte(meal.workDate, workDate), isNull(meal.deletedAt)))
    .all();
  const captures = db
    .select()
    .from(capture)
    .where(and(gte(capture.workDate, before), lte(capture.workDate, workDate)))
    .all();
  const workouts = db
    .select()
    .from(workout)
    .where(and(gte(workout.workDate, before), lte(workout.workDate, workDate)))
    .all();
  const known = [
    ...spans.filter(s => s.kind !== 'place' || s.workplace).map(timed),
    ...[...answers, ...workouts].map(timed),
    ...[...meals, ...captures].map(m => ({ start: m.at.getTime(), end: m.at.getTime() })),
  ].filter(s => s.start <= now);
  // Someone is looking at this morning, so they're up.
  if (now < onDate(workDate, '14:00', timezone)) known.push({ start: now, end: now });
  return known;
}

/** `day` is what's shown of it. The skipped time before it runs from what's shown of the day before. */
export function readNight(
  db: Db,
  day: DayView,
  now: number,
  timezone: string,
  shownLabels: readonly Label[] = LABELS,
): Night {
  const { workDate, previous, timeline } = day;
  const row = db.select().from(sleep).where(eq(sleep.workDate, workDate)).get();
  const measured = db.select().from(measuredNight).where(eq(measuredNight.workDate, workDate)).get();
  const known = row ?? measured;
  const said = known ? timed(known) : null;
  const night = { start: onDate(workDate, '00:00', timezone), end: onDate(workDate, '10:00', timezone) };
  const guess = said ? null : guessSleep(awakeAround(db, workDate, now, timezone), night);
  const shown = said ?? guess;

  const last = previous && readDay(db, previous, now);
  const before = last ? showDay(last, shownLabels).timeline?.end : undefined;
  const parts: Night['parts'] = [];
  const skip = (start: number | undefined, end: number | undefined) => {
    if (start !== undefined && end !== undefined && end - start >= MIN_GAP) parts.push({ kind: 'skipped', start, end });
  };
  if (!shownLabels.includes('sleep')) {
    skip(before, timeline?.start);
    return {
      sleep: null,
      saved: false,
      measured: null,
      guess: null,
      parts,
      times: { start: '', end: '' },
      recent: null,
    };
  }
  if (shown) {
    skip(before, shown.start);
    parts.push({ kind: 'sleep', ...shown });
    skip(Math.max(before ?? shown.end, shown.end), timeline?.start);
  } else skip(before, timeline?.start);

  const week = knownNights(db, t => and(gt(t.workDate, addDays(workDate, -RECENT)), lte(t.workDate, workDate)));
  return {
    sleep: said,
    saved: !!row,
    measured: measured ? { detail: measured.detail } : null,
    guess,
    parts,
    times: { start: shown ? clock24(shown.start, timezone) : '', end: shown ? clock24(shown.end, timezone) : '' },
    recent:
      week.length > 0
        ? { nights: week.length, average: week.reduce((sum, s) => sum + s.end - s.start, 0) / week.length }
        : null,
  };
}

/** Sleep in a stretch of time, whichever day it counts toward. */
export const sleepBetween = (db: Db, { start, end }: Stretch): Stretch[] =>
  knownNights(db, t => and(lt(t.startAt, new Date(end)), gt(t.endAt, new Date(start)))).map(s => ({
    start: Math.max(start, s.start),
    end: Math.min(end, s.end),
  }));

const clock = z.string().refine(isClock, 'Set both times.');
export const SleepForm = z.object({ start: clock, end: clock });

/** Save the night a day began with. It ends on that date, and starting at noon or later means the evening before. */
export function saveSleep(
  db: Db,
  workDate: string,
  form: z.infer<typeof SleepForm>,
  now: number,
  timezone: string,
): void {
  const start = onDate(form.start >= '12:00' ? addDays(workDate, -1) : workDate, form.start, timezone);
  const end = onDate(workDate, form.end, timezone);
  if (end <= start) throw new Refused('The end must be after the start.');
  if (end - start > LONGEST) throw new Refused("That's over 16 hours. Check AM and PM.");
  if (end > now) throw new Refused('The end is in the future.');
  const set = { startAt: new Date(start), endAt: new Date(end) };
  db.insert(sleep)
    .values({ workDate, ...set })
    .onConflictDoUpdate({ target: sleep.workDate, set })
    .run();
}

const instant = z.iso.datetime({ offset: true }).transform(s => new Date(s));
/** A night as something measured it. Sending it again corrects it. */
export const NightIn = z.object({
  start: instant,
  end: instant,
  detail: z.string().trim().min(1).max(100).nullable().default(null),
});

/** Take in a measured night. One saved by hand stays as it is. */
export function receiveNight(
  db: Db,
  workDate: string,
  { start, end, detail }: z.infer<typeof NightIn>,
  now: number,
  timezone: string,
): void {
  if (end <= start) throw new RangeError('The night ends before it starts.');
  if (end.getTime() - start.getTime() > LONGEST) throw new RangeError('The night is over 16 hours.');
  if (end.getTime() > now) throw new RangeError('The night ends in the future.');
  if (
    end.getTime() < onDate(workDate, '00:00', timezone) ||
    end.getTime() >= onDate(addDays(workDate, 1), '00:00', timezone)
  ) {
    throw new RangeError(`The night ends ${end.toISOString()}, which isn't on ${workDate}.`);
  }
  const set = { startAt: start, endAt: end, detail };
  db.insert(measuredNight)
    .values({ workDate, ...set })
    .onConflictDoUpdate({ target: measuredNight.workDate, set })
    .run();
}

/** Forget what was saved by hand. A measured night shows again. */
export function removeSleep(db: Db, workDate: string): void {
  db.delete(sleep).where(eq(sleep.workDate, workDate)).run();
}
