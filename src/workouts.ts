import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { z } from 'zod';

import { type Db, schema } from './db/index.ts';
import { Refused } from './refused.ts';
import { MINUTE, atClock, clock24 } from './time.ts';
import type { WorkoutIn } from './timeline.ts';

const { workout } = schema;

/** Exercise. It stays in Daybook: hours are all that ever leaves. */

const USUAL_DAYS = 90;
const USUAL = 3;

export const WorkoutForm = z.object({
  /** Empty: a new one. */
  id: z.string().max(100),
  what: z.string().trim().min(1, 'Say what you did.').max(1000),
  /** Local HH:MM. */
  start: z.string(),
  end: z.string(),
});
export type WorkoutForm = z.infer<typeof WorkoutForm>;

/** With its times both as moments, and as local HH:MM for editing. */
export type WorkoutView = WorkoutIn & { times: Pick<WorkoutForm, 'start' | 'end'> };

const view = ({ id, what, startAt, endAt }: typeof workout.$inferSelect, timezone: string): WorkoutView => ({
  id,
  what,
  start: startAt.getTime(),
  end: endAt.getTime(),
  times: { start: clock24(startAt.getTime(), timezone), end: clock24(endAt.getTime(), timezone) },
});

export const readWorkouts = (db: Db, workDate: string, timezone: string): WorkoutView[] =>
  db
    .select()
    .from(workout)
    .where(eq(workout.workDate, workDate))
    .orderBy(asc(workout.startAt))
    .all()
    .map(w => view(w, timezone));

export function saveWorkout(db: Db, workDate: string, form: WorkoutForm, now: number, timezone: string): void {
  const { id, what } = form;
  const start = atClock(workDate, form.start, timezone);
  const end = atClock(workDate, form.end, timezone);
  if (start === null || end === null) throw new Refused('Set both times.');
  if (end <= start) throw new Refused('The end must be after the start.');
  if (end > now) throw new Refused('The end is in the future.');
  const set = { what, startAt: new Date(start), endAt: new Date(end) };
  if (!id) {
    db.insert(workout)
      .values({ id: crypto.randomUUID(), workDate, ...set })
      .run();
    return;
  }
  const mine = and(eq(workout.id, id), eq(workout.workDate, workDate));
  if (!db.update(workout).set(set).where(mine).returning().get())
    throw new Refused('This workout was removed. Reload the day.');
}

export function removeWorkout(db: Db, workDate: string, id: string): void {
  db.delete(workout)
    .where(and(eq(workout.id, id), eq(workout.workDate, workDate)))
    .run();
}

export type UsualWorkout = Pick<WorkoutForm, 'what' | 'start' | 'end'>;

/** What's done most often lately, with the times it was last at: a class tends to keep its hour. */
export function usualWorkouts(db: Db, now: number, timezone: string): UsualWorkout[] {
  const recent = db
    .select()
    .from(workout)
    .where(gt(workout.startAt, new Date(now - USUAL_DAYS * 24 * 60 * MINUTE)))
    .orderBy(desc(workout.startAt))
    .all()
    .map(w => view(w, timezone));
  const seen = new Map<string, UsualWorkout & { count: number }>();
  for (const { what, times } of recent) {
    const key = what.toLowerCase();
    const known = seen.get(key);
    if (known) known.count++;
    else seen.set(key, { what, ...times, count: 1 });
  }
  return [...seen.values()]
    .sort((a, b) => b.count - a.count)
    .slice(0, USUAL)
    .map(({ count: _, ...w }) => w);
}
