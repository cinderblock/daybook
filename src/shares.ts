import { and, asc, eq, gt, gte, isNotNull, isNull, lte } from 'drizzle-orm';
import { z } from 'zod';

import { type Db, schema } from './db/index.ts';
import { hashOf, newCode } from './secrets.ts';
import { MINUTE, addDays, formatDuration, formatRange, formatTime, workDateOf } from './time.ts';

const { meal, share, workout } = schema;

/**
 * Links that let someone without a sign-in see food and workouts. What a link shows is read from those two tables and
 * no others, so nothing else can slip through.
 */

/** How many days a link works. */
const LASTS = 90;
/** How many days it shows, counting today. */
const SHOWS = 30;

export const ShareForm = z.object({
  name: z.string().trim().min(1, "Say who it's for.").max(100),
  restaurants: z.enum(['true', 'false']).transform(v => v === 'true'),
});

type Share = typeof share.$inferSelect;
export interface ShareView {
  id: string;
  name: string;
  restaurants: boolean;
  expires: number;
  /** Null: never. */
  opened: number | null;
}

/** Make a link's code. Only its hash is kept, so this is the one time it can be read. */
export function createShare(db: Db, form: z.infer<typeof ShareForm>, now: number): { id: string; code: string } {
  db.delete(share)
    .where(lte(share.expiresAt, new Date(now)))
    .run();
  const id = crypto.randomUUID();
  const code = newCode('bfv_');
  const expiresAt = new Date(now + LASTS * 24 * 60 * MINUTE);
  db.insert(share)
    .values({ id, hash: hashOf(code), ...form, createdAt: new Date(now), expiresAt })
    .run();
  return { id, code };
}

/** The links that still work. */
export const readShares = (db: Db, now: number): ShareView[] =>
  db
    .select()
    .from(share)
    .where(gt(share.expiresAt, new Date(now)))
    .orderBy(asc(share.createdAt))
    .all()
    .map(({ id, name, restaurants, expiresAt, openedAt }) => ({
      id,
      name,
      restaurants,
      expires: expiresAt.getTime(),
      opened: openedAt && openedAt.getTime(),
    }));

export function removeShare(db: Db, id: string): void {
  db.delete(share).where(eq(share.id, id)).run();
}

/** The link this code belongs to, noting that it was opened. Null: it ended, or never was. */
export const openShare = (db: Db, code: string, now: number): Share | null =>
  db
    .update(share)
    .set({ openedAt: new Date(now) })
    .where(and(eq(share.hash, hashOf(code)), gt(share.expiresAt, new Date(now))))
    .returning()
    .get() ?? null;

export interface SharedMeal {
  time: string;
  /** Null: left out, because it can say where it was eaten. */
  name: string | null;
  items: string[];
  calories: number | null;
}
export interface SharedDay {
  date: string;
  meals: SharedMeal[];
  workouts: { time: string; length: string; what: string }[];
}

/** What a link shows, the latest day first. Times are already words, so the browser isn't told the time zone. */
export function readShared(
  db: Db,
  { restaurants }: Pick<Share, 'restaurants'>,
  now: number,
  timezone: string,
): SharedDay[] {
  const today = workDateOf(now, timezone);
  const from = addDays(today, 1 - SHOWS);
  const days = new Map<string, SharedDay>();
  const on = (date: string): SharedDay => {
    const day = days.get(date) ?? { date, meals: [], workouts: [] };
    days.set(date, day);
    return day;
  };

  const meals = db
    .select()
    .from(meal)
    .where(and(gte(meal.workDate, from), lte(meal.workDate, today), isNull(meal.deletedAt)))
    .orderBy(asc(meal.at))
    .all();
  const places = restaurants ? null : receiptNames(db);
  for (const { workDate, at, name, items, calories } of meals) {
    on(workDate).meals.push({
      time: formatTime(at.getTime(), timezone),
      name: places && (items.length > 0 || places.has(name.toLowerCase())) ? null : name,
      items: items.map(i => i.name),
      calories,
    });
  }

  const workouts = db
    .select()
    .from(workout)
    .where(and(gte(workout.workDate, from), lte(workout.workDate, today)))
    .orderBy(asc(workout.startAt))
    .all();
  for (const { workDate, startAt, endAt, what } of workouts) {
    const [start, end] = [startAt.getTime(), endAt.getTime()];
    on(workDate).workouts.push({
      time: formatRange(start, end, timezone),
      length: formatDuration(end - start),
      what,
    });
  }
  return [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
}

/** A meal from a receipt is usually named after the restaurant. A usual meal copied from one keeps its name. */
const receiptNames = (db: Db): Set<string> =>
  new Set(
    db
      .select({ name: meal.name })
      .from(meal)
      .where(isNotNull(meal.key))
      .all()
      .map(m => m.name.toLowerCase()),
  );
