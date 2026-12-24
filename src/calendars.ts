import { and, asc, eq, gte, inArray, lt, notInArray } from 'drizzle-orm';

import { CalendarError, type CalendarSource } from './calendar/types.ts';
import { type Db, schema } from './db/index.ts';
import { Refused } from './refused.ts';
import type { Seal } from './seal.ts';
import { MINUTE, dayEnd, workDateOf } from './time.ts';

const { calendar, calendarAccount, calendarEvent } = schema;
const DAY = 24 * 60 * MINUTE;
/** Events can still move after their day, but rarely a month later. */
const BACK = 30 * DAY;
const AHEAD = DAY;
const EVERY = 5 * MINUTE;
/** One failed read says little. This long without a good one is worth saying. */
const OVERDUE = 30 * MINUTE;

/** Calendar accounts: connecting them, choosing calendars, and keeping a copy of their events. */

export interface CalendarEvent {
  start: number;
  end: number;
  title: string;
  /** Marked private in the calendar. Its title stays in Daybook. */
  private: boolean;
}

export interface AccountView {
  email: string;
  problem: string | null;
  calendars: { id: number; name: string; chosen: boolean }[];
}

export const readAccounts = (db: Db): AccountView[] =>
  db
    .select({ email: calendarAccount.email, problem: calendarAccount.problem })
    .from(calendarAccount)
    .orderBy(asc(calendarAccount.email))
    .all()
    .map(account => ({
      ...account,
      calendars: db
        .select({ id: calendar.id, name: calendar.name, chosen: calendar.chosen })
        .from(calendar)
        .where(eq(calendar.account, account.email))
        .orderBy(asc(calendar.name))
        .all(),
    }));

/** A work day's events. One that's on several calendars counts once, and is private if any copy is. */
export function eventsOn(db: Db, workDate: string): CalendarEvent[] {
  const events = new Map<string, CalendarEvent>();
  for (const e of db.select().from(calendarEvent).where(eq(calendarEvent.workDate, workDate)).all()) {
    const start = e.startAt.getTime();
    const key = `${start} ${e.uid}`;
    const other = events.get(key);
    events.set(key, {
      start,
      end: e.endAt.getTime(),
      title: other?.title ?? e.title,
      private: e.private || (other?.private ?? false),
    });
  }
  return [...events.values()].sort((a, b) => a.start - b.start || a.end - b.end);
}

export class Calendars {
  private lastRead = -Infinity;

  constructor(
    private readonly db: Db,
    readonly source: CalendarSource,
    private readonly seal: Seal,
    private readonly timezone: string,
  ) {}

  /** Finish connecting an account. At first only its own calendar is chosen. False: it wasn't allowed to. */
  async connect(code: string, verifier: string, now: number): Promise<boolean> {
    const token = await this.source.redeem(code, verifier);
    if (!token) return false;
    const email = (await this.source.calendars(token)).find(c => c.primary)?.id;
    if (!email) throw new CalendarError('That account has no calendar of its own.');
    const set = { token: this.seal.seal(token), problem: null };
    this.db
      .insert(calendarAccount)
      .values({ email, ...set })
      .onConflictDoUpdate({ target: calendarAccount.email, set })
      .run();
    await this.read(email, now);
    return true;
  }

  async choose(id: number, chosen: boolean, now: number): Promise<void> {
    const row = this.db.update(calendar).set({ chosen }).where(eq(calendar.id, id)).returning().get();
    if (!row) throw new Refused('That calendar is gone. Reload the page.');
    if (chosen) await this.read(row.account, now);
    else this.db.delete(calendarEvent).where(eq(calendarEvent.calendarId, id)).run();
  }

  /** Switch all of an account's calendars on or off. */
  async chooseAll(email: string, chosen: boolean, now: number): Promise<void> {
    const rows = this.db.update(calendar).set({ chosen }).where(eq(calendar.account, email)).returning().all();
    if (rows.length === 0) throw new Refused('That account is gone. Reload the page.');
    if (chosen) return this.read(email, now);
    const ids = rows.map(r => r.id);
    this.db.delete(calendarEvent).where(inArray(calendarEvent.calendarId, ids)).run();
  }

  /** Forget an account and its events here, and give up access at the source. */
  async disconnect(email: string): Promise<void> {
    const row = this.db.delete(calendarAccount).where(eq(calendarAccount.email, email)).returning().get();
    if (!row) return;
    try {
      await this.source.revoke(this.seal.open(row.token));
    } catch (error) {
      console.error('Giving up access to a calendar account failed:', error);
      throw new Refused(
        "It's disconnected here, but Google didn't confirm. Remove Daybook at myaccount.google.com/connections too.",
      );
    }
  }

  /** Read every account, if it's time to. */
  async readDue(now: number): Promise<void> {
    if (now - this.lastRead < EVERY) return;
    this.lastRead = now;
    for (const { email } of this.db.select().from(calendarAccount).all()) await this.read(email, now);
  }

  /** Read one account. A failure is kept with the account, for the owner to see. */
  private async read(email: string, now: number): Promise<void> {
    const row = this.db.select().from(calendarAccount).where(eq(calendarAccount.email, email)).get();
    if (!row) return;
    // If it's connected again meanwhile, how this went says nothing about the new token.
    const same = and(eq(calendarAccount.email, email), eq(calendarAccount.token, row.token));
    const note = (set: { problem: string | null; syncedAt?: Date }) =>
      this.db.update(calendarAccount).set(set).where(same).run();
    try {
      await this.copy(email, this.seal.open(row.token), now);
      note({ problem: null, syncedAt: new Date(now) });
    } catch (error) {
      console.error('Reading a calendar account failed:', error);
      const known = error instanceof CalendarError;
      if (known && !error.reconnect && row.syncedAt && now - row.syncedAt.getTime() < OVERDUE) return;
      note({ problem: known ? error.message : "Something went wrong reading it. The server's log says what." });
    }
  }

  private async copy(email: string, token: string, now: number): Promise<void> {
    const { db, source, timezone } = this;
    const found = await source.calendars(token);
    db.transaction(tx => {
      // It may have been disconnected while the source was answering.
      if (!tx.select().from(calendarAccount).where(eq(calendarAccount.email, email)).get()) return;
      const mine = eq(calendar.account, email);
      const isNew = !tx.select().from(calendar).where(mine).get();
      const ids = found.map(c => c.id);
      tx.delete(calendar)
        .where(and(mine, notInArray(calendar.sourceId, ids)))
        .run();
      for (const c of found) {
        tx.insert(calendar)
          .values({ account: email, sourceId: c.id, name: c.name, chosen: isNew && c.primary })
          .onConflictDoUpdate({ target: [calendar.account, calendar.sourceId], set: { name: c.name } })
          .run();
      }
    });

    const from = now - BACK;
    const to = now + AHEAD;
    const chosen = and(eq(calendar.account, email), eq(calendar.chosen, true));
    for (const { id, sourceId } of db.select().from(calendar).where(chosen).all()) {
      const events = await source.events(token, sourceId, from, to);
      const rows = events
        .filter(e => e.start >= from && e.end > e.start)
        .map(e => {
          const workDate = workDateOf(e.start, timezone);
          return {
            calendarId: id,
            uid: e.uid,
            workDate,
            startAt: new Date(e.start),
            // One that runs for days counts for the day it starts in.
            endAt: new Date(Math.min(e.end, dayEnd(workDate, timezone))),
            title: e.title || 'Untitled event',
            private: e.private,
          };
        });
      db.transaction(tx => {
        const still = and(eq(calendar.id, id), eq(calendar.chosen, true));
        if (!tx.select().from(calendar).where(still).get()) return;
        const window = [gte(calendarEvent.startAt, new Date(from)), lt(calendarEvent.startAt, new Date(to))];
        tx.delete(calendarEvent)
          .where(and(eq(calendarEvent.calendarId, id), ...window))
          .run();
        for (const row of rows) tx.insert(calendarEvent).values(row).run();
      });
    }
  }
}
