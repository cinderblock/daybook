import { and, asc, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';

import { type Db, schema } from './db/index.ts';
import { Refused } from './refused.ts';
import { workDateOf } from './time.ts';
import type { JotIn } from './timeline.ts';

const { day, jot } = schema;

/** Words about time that nobody has sorted into jobs yet. They never add hours by themselves. */

const unsorted = (id: string) => and(eq(jot.id, id), isNull(jot.sortedAt));

/** Keep what was written. Saving the same one again changes its words, not its time. */
export function saveJot(db: Db, { id, text }: { id: string; text: string }, now: number, timezone: string): void {
  const workDate = workDateOf(now, timezone);
  db.transaction(tx => {
    const old = tx.select().from(jot).where(eq(jot.id, id)).get();
    if (old?.sortedAt) throw new Refused('This note was already sorted. Reload to write a new one.');
    if (old) {
      tx.update(jot).set({ text }).where(eq(jot.id, id)).run();
      return;
    }
    tx.insert(day)
      .values({ workDate, receivedAt: new Date(now), warnings: [] })
      .onConflictDoNothing()
      .run();
    tx.insert(jot)
      .values({ id, workDate, at: new Date(now), text })
      .run();
  });
}

/** A note written somewhere else, sent along with the day. */
export const NoteIn = z.object({
  /** Made by the sender: sending it again adds nothing, even once it's sorted. */
  id: z.uuid(),
  at: z.iso.datetime({ offset: true }).transform(s => new Date(s)),
  text: z.string().trim().min(1).max(2000),
});
export type NoteIn = z.infer<typeof NoteIn>;

export function receiveNotes(tx: Db, workDate: string, notes: NoteIn[], timezone: string): void {
  for (const n of notes) {
    if (workDateOf(n.at.getTime(), timezone) !== workDate) {
      throw new RangeError(`A note was written ${n.at.toISOString()}, which isn't in the work day ${workDate}`);
    }
    tx.insert(jot)
      .values({ workDate, ...n })
      .onConflictDoNothing()
      .run();
  }
}

export const readJot = (db: Db, id: string) => db.select().from(jot).where(unsorted(id)).get() ?? null;

/** Take it back, as if it was never written. */
export const dropJot = (db: Db, id: string): void => void db.delete(jot).where(unsorted(id)).run();

export function markSorted(db: Db, workDate: string, ids: string[], now: number): void {
  db.update(jot)
    .set({ sortedAt: new Date(now) })
    .where(and(eq(jot.workDate, workDate), inArray(jot.id, ids), isNull(jot.sortedAt)))
    .run();
}

/** So a sender can tell a sorted note from one that never arrived. */
export const sortedOn = (db: Db, workDate: string): string[] =>
  db
    .select({ id: jot.id })
    .from(jot)
    .where(and(eq(jot.workDate, workDate), isNotNull(jot.sortedAt)))
    .orderBy(asc(jot.at))
    .all()
    .map(j => j.id);

export const jotsOn = (db: Db, workDate: string): JotIn[] =>
  db
    .select()
    .from(jot)
    .where(and(eq(jot.workDate, workDate), isNull(jot.sortedAt)))
    .orderBy(asc(jot.at))
    .all()
    .map(j => ({ id: j.id, at: j.at.getTime(), text: j.text }));
