import { and, asc, desc, eq, gt, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';

import { type Db, schema } from './db/index.ts';
import { Refused } from './refused.ts';
import { MINUTE, atClock, clock24, workDateOf } from './time.ts';

const { day, meal } = schema;

/** What was eaten. It stays in Daybook: hours are all that ever leaves. */

const USUAL_DAYS = 90;
const USUAL = 5;

export const calories = z.number().int().min(0).max(10_000);
export const MealItem = z.object({ name: z.string().trim().min(1).max(200), calories: calories.nullable() });
export type MealItem = z.infer<typeof MealItem>;

export const MealForm = z.object({
  /** Empty: a new one. */
  id: z.string().max(100),
  /** Local HH:MM. */
  time: z.string(),
  name: z.string().trim().min(1, 'Say what it was.').max(300),
  items: z.array(MealItem).max(50),
  calories: calories.nullable(),
});

export interface MealView {
  id: string;
  at: number;
  /** Local HH:MM, for editing. */
  time: string;
  name: string;
  items: MealItem[];
  calories: number | null;
}

export function readMeals(db: Db, workDate: string, timezone: string): MealView[] {
  return db
    .select()
    .from(meal)
    .where(and(eq(meal.workDate, workDate), isNull(meal.deletedAt)))
    .orderBy(asc(meal.at))
    .all()
    .map(({ id, at, name, items, calories }) => ({
      id,
      at: at.getTime(),
      time: clock24(at.getTime(), timezone),
      name,
      items,
      calories,
    }));
}

export function saveMeal(db: Db, workDate: string, form: z.infer<typeof MealForm>, timezone: string): void {
  const at = atClock(workDate, form.time, timezone);
  if (at === null) throw new Refused('Set the time.');
  const { id, name, items, calories } = form;
  const set = { at: new Date(at), name, items, calories };
  if (!id) {
    db.insert(meal)
      .values({ id: crypto.randomUUID(), workDate, ...set })
      .run();
    return;
  }
  const mine = and(eq(meal.id, id), eq(meal.workDate, workDate), isNull(meal.deletedAt));
  if (
    !db
      .update(meal)
      .set({ ...set, edited: true })
      .where(mine)
      .returning()
      .get()
  )
    throw new Refused('That was removed. Reload the day.');
}

/** One that came with a key leaves its key behind, so the same receipt can't bring it back. */
export function removeMeal(db: Db, workDate: string, id: string): void {
  const mine = and(eq(meal.id, id), eq(meal.workDate, workDate));
  db.delete(meal)
    .where(and(mine, isNull(meal.key)))
    .run();
  db.update(meal).set({ deletedAt: new Date() }).where(mine).run();
}

export type Usual = Pick<MealView, 'name' | 'items' | 'calories'>;

/** What's eaten most often lately, as it was the last time. */
export function usualMeals(db: Db, now: number): Usual[] {
  const since = new Date(now - USUAL_DAYS * 24 * 60 * MINUTE);
  const recent = db
    .select()
    .from(meal)
    .where(and(gt(meal.at, since), isNull(meal.deletedAt), isNotNull(meal.calories)))
    .orderBy(desc(meal.at))
    .all();
  const seen = new Map<string, Usual & { times: number }>();
  for (const { name, items, calories } of recent) {
    const key = name.toLowerCase();
    const known = seen.get(key);
    if (known) known.times++;
    else seen.set(key, { name, items, calories, times: 1 });
  }
  return [...seen.values()]
    .sort((a, b) => b.times - a.times)
    .slice(0, USUAL)
    .map(({ times: _, ...m }) => m);
}

/** A meal from a receipt, sent along with the day. */
export const MealIn = z.object({
  /** The receipt's own identity: sending it again corrects the meal, and never adds another. */
  key: z.string().min(1).max(300),
  at: z.iso.datetime({ offset: true }).transform(s => new Date(s)),
  name: z.string().trim().min(1).max(300),
  items: z
    .array(MealItem.extend({ calories: calories.nullable().default(null) }))
    .max(50)
    .default([]),
  calories: calories.nullable().default(null),
});

export type MealIn = z.infer<typeof MealIn>;

/** Take in meals, or correct ones sent before. Returns the keys left alone, because they were changed or removed here. */
export function receiveMeals(tx: Db, workDate: string, meals: MealIn[], timezone: string): string[] {
  const kept: string[] = [];
  for (const m of meals) {
    if (workDateOf(m.at.getTime(), timezone) !== workDate) {
      throw new RangeError(`"${m.name}" was at ${m.at.toISOString()}, which isn't in the work day ${workDate}`);
    }
    const taken = tx
      .insert(meal)
      .values({ id: crypto.randomUUID(), workDate, ...m })
      .onConflictDoUpdate({
        target: meal.key,
        set: { workDate, ...m },
        setWhere: and(eq(meal.edited, false), isNull(meal.deletedAt)),
      })
      .returning()
      .get();
    if (!taken) kept.push(m.key);
  }
  return kept;
}

/** Meals sent alone, leaving the rest of the day as it is. */
export const MealsIn = z.object({ meals: z.array(MealIn).min(1).max(50) });

export function publishMeals(db: Db, workDate: string, meals: MealIn[], timezone: string): string[] {
  return db.transaction(tx => {
    // A day is only shown once it's here. Sending it later replaces the warning.
    tx.insert(day)
      .values({ workDate, receivedAt: new Date(), warnings: ['Only meals were sent for this day.'] })
      .onConflictDoNothing()
      .run();
    return receiveMeals(tx as unknown as Db, workDate, meals, timezone);
  });
}
