import { and, desc, eq, gte, lt } from 'drizzle-orm';
import { z } from 'zod';

import type { Assistant } from './assistant/types.ts';
import { type Db, schema } from './db/index.ts';
import { MINUTE, addDays, workDateOf } from './time.ts';
import type { SpanIn } from './timeline.ts';
import type { Timesheet } from './timesheet/types.ts';

const { day, setting, sorting, span } = schema;

/**
 * Which job each of today's activities is probably for. Live activity arrives without jobs, and is replaced every few
 * minutes, so this is kept by label. It shapes today's picture and nudges only: hours come from the day's review.
 */

const AUTO = 'autosort';
const TRIED = 'autosort-tried';
/** Automatic sorting asks at most this often, and only when something new has come up. */
const EVERY = 30 * MINUTE;
/** Anything shorter isn't worth asking about by itself. */
const WORTH_SORTING = 10 * MINUTE;
const EXAMPLE_DAYS = 14;
const MAX_EXAMPLES = 200;

export const SortForm = z.object({
  label: z.string().min(1).max(200),
  /** Empty: not work. */
  job: z.string().max(300),
});

export interface Sorted {
  label: string;
  minutes: number;
  /** Null: not sorted yet. */
  kind: 'work' | 'personal' | 'unsure' | null;
  job: string | null;
}

const rowsFor = (db: Db, workDate: string) =>
  new Map(
    db
      .select()
      .from(sorting)
      .where(eq(sorting.workDate, workDate))
      .all()
      .map(r => [r.label, r]),
  );

/** Give live activity the jobs it was sorted into. */
export function withJobs<T extends Pick<SpanIn, 'kind' | 'label' | 'job'>>(db: Db, workDate: string, spans: T[]): T[] {
  const rows = rowsFor(db, workDate);
  return spans.map(s => (s.kind === 'activity' && !s.job ? { ...s, job: rows.get(s.label)?.job ?? null } : s));
}

/** Today's activities, longest first. Null once the day has been reviewed: its jobs are settled then. */
export function readSorting(db: Db, workDate: string): Sorted[] | null {
  if (!db.select().from(day).where(eq(day.workDate, workDate)).get()?.coveredTo) return null;
  const rows = rowsFor(db, workDate);
  const time = new Map<string, number>();
  const activity = and(eq(span.workDate, workDate), eq(span.kind, 'activity'));
  for (const s of db.select().from(span).where(activity).all()) {
    if (!s.job) time.set(s.label, (time.get(s.label) ?? 0) + s.endAt.getTime() - s.startAt.getTime());
  }
  return [...time]
    .filter(([, ms]) => ms >= MINUTE)
    .sort((a, b) => b[1] - a[1])
    .map(([label, ms]) => {
      const row = rows.get(label);
      return { label, minutes: Math.round(ms / MINUTE), kind: row?.kind ?? null, job: row?.job ?? null };
    });
}

/** Say what an activity is by hand. That stands, whatever is sorted later. */
export function setSorting(db: Db, workDate: string, { label, job }: z.infer<typeof SortForm>): void {
  const set = { kind: job ? ('work' as const) : ('personal' as const), job: job || null };
  db.insert(sorting)
    .values({ workDate, label, ...set })
    .onConflictDoUpdate({ target: [sorting.workDate, sorting.label], set })
    .run();
}

/** How activities were sorted lately, newest first: by the reviews, and here. */
function examples(db: Db, workDate: string): { label: string; job: string | null }[] {
  const since = addDays(workDate, -EXAMPLE_DAYS);
  const reviewed = db
    .selectDistinct({ label: span.label, job: span.job, workDate: span.workDate })
    .from(span)
    .innerJoin(day, eq(day.workDate, span.workDate))
    .where(and(eq(span.kind, 'activity'), gte(span.workDate, since), lt(span.workDate, workDate)))
    .orderBy(desc(span.workDate))
    .all();
  const sorted = db
    .select()
    .from(sorting)
    .where(gte(sorting.workDate, since))
    .orderBy(desc(sorting.workDate))
    .all()
    .filter(r => r.kind !== 'unsure');
  const seen = new Map<string, { label: string; job: string | null }>();
  // The reviews sent jobs with their activity; a day that was never reviewed has none to teach.
  for (const { label, job } of [...sorted, ...reviewed.filter(r => r.job)]) {
    if (!seen.has(label)) seen.set(label, { label, job });
  }
  return [...seen.values()].slice(0, MAX_EXAMPLES);
}

/** Sort whatever hasn't been yet. Returns how many were. Nothing new costs nothing. */
export async function sortActivity(
  db: Db,
  assistant: Assistant,
  timesheet: Timesheet,
  workDate: string,
): Promise<number> {
  const waiting = (readSorting(db, workDate) ?? []).filter(s => s.kind === null);
  if (waiting.length === 0) return 0;
  const jobs = (await timesheet.jobs(workDate)).map(j => j.fullName);
  const reply = await assistant.sort({
    activities: waiting.map(({ label, minutes }) => ({ label, minutes })),
    jobs,
    examples: examples(db, workDate).filter(e => !e.job || jobs.includes(e.job)),
  });
  const answers = new Map(reply.map(r => [r.label, r]));
  for (const { label } of waiting) {
    // One it said nothing about is unsure too, so it isn't asked about again and again.
    const { kind, job } = answers.get(label) ?? { kind: 'unsure' as const, job: null };
    // Something said by hand in the meantime stands.
    db.insert(sorting).values({ workDate, label, kind, job }).onConflictDoNothing().run();
  }
  return waiting.length;
}

const get = (db: Db, key: string) => db.select().from(setting).where(eq(setting.key, key)).get()?.value ?? null;
const put = (db: Db, key: string, value: string) =>
  db.insert(setting).values({ key, value }).onConflictDoUpdate({ target: setting.key, set: { value } }).run();

export const sortsByItself = (db: Db): boolean => get(db, AUTO) === 'on';
export const setSortsByItself = (db: Db, on: boolean): void => void put(db, AUTO, on ? 'on' : 'off');

/** Sort today's new activity, if that's switched on and it's time. */
export async function runAutoSort(
  db: Db,
  assistant: Assistant,
  timesheet: Timesheet,
  now: number,
  timezone: string,
): Promise<number> {
  if (!sortsByItself(db) || now - Number(get(db, TRIED) ?? 0) < EVERY) return 0;
  const workDate = workDateOf(now, timezone);
  const due = readSorting(db, workDate)?.some(s => s.kind === null && s.minutes * MINUTE >= WORTH_SORTING);
  if (!due) return 0;
  // Written first, so a failure waits its turn too.
  put(db, TRIED, String(now));
  return sortActivity(db, assistant, timesheet, workDate);
}
