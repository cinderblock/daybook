import { asc, eq, gte } from 'drizzle-orm';

import type { CaptureSource } from './captures/types.ts';
import { type Db, schema } from './db/index.ts';
import { MINUTE, workDateOf } from './time.ts';
import type { CaptureIn } from './timeline.ts';

const { capture } = schema;
const BACK = 30 * 24 * 60 * MINUTE;
const EVERY = 5 * MINUTE;
/** One failed read says little. This long without a good one is worth saying. */
const OVERDUE = 30 * MINUTE;

/** A copy of what was jotted down elsewhere, to show when it was. It stays in Daybook: hours are all that ever leaves. */

export const capturesOn = (db: Db, workDate: string): CaptureIn[] =>
  db
    .select()
    .from(capture)
    .where(eq(capture.workDate, workDate))
    .orderBy(asc(capture.at))
    .all()
    .map(({ at, kind, text, url }) => ({ at: at.getTime(), kind, text, url }));

export class Captures {
  private lastTry = -Infinity;
  private lastGood: number;

  constructor(
    private readonly db: Db,
    private readonly source: CaptureSource,
    private readonly timezone: string,
    now: number,
  ) {
    this.lastGood = now;
  }

  /** Nothing has been read for a while, so some may be missing. */
  overdue(now: number): boolean {
    return now - this.lastGood > OVERDUE;
  }

  /** Read them again, if it's time to. They change after they're made: a recording becomes words, and gets a title. */
  async readDue(now: number): Promise<void> {
    if (now - this.lastTry < EVERY) return;
    this.lastTry = now;
    const { from, captures } = await this.source.since(now - BACK);
    this.db.transaction(tx => {
      tx.delete(capture)
        .where(gte(capture.at, new Date(from)))
        .run();
      for (const { at, ...c } of captures) {
        tx.insert(capture)
          .values({ ...c, at: new Date(at), workDate: workDateOf(at, this.timezone) })
          .run();
      }
    });
    this.lastGood = now;
  }
}
