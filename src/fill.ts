import { and, eq, gt, lt } from 'drizzle-orm';

import { type Assistant, AssistantError } from './assistant/types.ts';
import { type CheckIn, recentJobs, saveBlock } from './checkin.ts';
import { readDay } from './days.ts';
import { type Db, schema } from './db/index.ts';
import { Refused } from './refused.ts';
import { readSorting } from './sorting.ts';
import { MINUTE, atClock, clock24, dayEnd, formatRange, workDateOf } from './time.ts';

const { answer, span } = schema;

/** Filling a day in from plain words: the assistant proposes blocks, and each one is added by hand. */

export interface Proposal {
  /** Tells one reply from the next. */
  id: string;
  blocks: (CheckIn & {
    /** Minutes in it that a computer already recorded, which the hours may count too. */
    recorded: number;
  })[];
  question: string | null;
}

export async function proposeFill(
  db: Db,
  assistant: Assistant,
  request: { workDate: string; words: string; jobs: string[] },
  now: number,
  timezone: string,
): Promise<Proposal> {
  const { workDate, words } = request;
  const recent = recentJobs(db).filter(j => request.jobs.includes(j));
  const reply = await assistant.fill({
    words,
    workDate,
    now: workDateOf(now, timezone) === workDate ? clock24(now, timezone) : null,
    known: knownLines(db, workDate, timezone),
    jobs: [...new Set([...recent, ...request.jobs])],
  });
  const blocks = reply.blocks.map(b => {
    const start = atClock(workDate, b.start, timezone);
    let end = atClock(workDate, b.end, timezone);
    // As an end, 06:00 is where the day stops.
    if (start !== null && end === atClock(workDate, '06:00', timezone)) end = dayEnd(workDate, timezone);
    if (start === null || end === null || end <= start) {
      throw new AssistantError("The times didn't come out right. Say when it started and ended.");
    }
    return { start, end, job: b.job, note: b.note.trim().slice(0, 500) };
  });
  return {
    id: crypto.randomUUID(),
    question: reply.question,
    blocks: blocks.map(b => ({ ...b, recorded: recordedMinutes(db, workDate, b) })),
  };
}

/** The day as the timeline shows it, one line per thing. */
function knownLines(db: Db, workDate: string, timezone: string): string[] {
  const view = readDay(db, workDate);
  if (!view?.timeline) return [];
  const range = (s: { start: number; end: number }) => `${clock24(s.start, timezone)}-${clock24(s.end, timezone)}`;
  const say = {
    work: 'Worked on',
    personal: view.live ? 'On the computer' : 'Not work',
    gap: 'Gap: nothing recorded',
    answer: 'Already filled in',
    event: 'On the calendar',
    place: '',
    capture: '',
    jot: '',
    workout: '',
  };
  return [
    ...view.timeline.places.map(p => ({
      at: p.start,
      text: `${range(p)} ${p.color === null ? '' : 'At: '}${p.label}`,
    })),
    ...view.timeline.marks
      // A private event is the owner's business, and so are captures and workouts. Neither a capture nor a jot has an end.
      .filter(m => m.end !== null && !m.private && m.kind !== 'workout')
      .map(m => ({
        at: m.start,
        text: `${range({ start: m.start, end: m.end! })} ${[say[m.kind], m.text].filter(Boolean).join(': ')}`,
      })),
  ]
    .sort((a, b) => a.at - b.at)
    .map(x => x.text);
}

/** How much of a block has computer activity that the day's hours count, or will once it's reviewed. */
function recordedMinutes(db: Db, workDate: string, block: { start: number; end: number }): number {
  // Live activity hasn't been judged, so all of it may count, except what was sorted as not work.
  const live = readSorting(db, workDate);
  const personal = new Set(live?.filter(s => s.kind === 'personal').map(s => s.label));
  const spans = db
    .select()
    .from(span)
    .where(and(eq(span.workDate, workDate), eq(span.kind, 'activity')))
    .orderBy(span.startAt)
    .all()
    .filter(s => s.job || (live && !personal.has(s.label)));
  let total = 0;
  let from = block.start;
  for (const s of spans) {
    from = Math.max(from, s.startAt.getTime());
    const to = Math.min(block.end, s.endAt.getTime());
    if (to > from) {
      total += to - from;
      from = to;
    }
  }
  return Math.round(total / MINUTE);
}

/** Add one proposed block. Unlike answering a gap, it never replaces what was already said. */
export function addBlock(db: Db, workDate: string, block: CheckIn, now: number, timezone: string): void {
  const { start, end } = block;
  if (end <= start) throw new Refused('That ends before it starts.');
  if (workDateOf(start, timezone) !== workDate || workDateOf(end - 1, timezone) !== workDate) {
    throw new Refused("That isn't all in this day, which runs from 6 AM to 6 AM.");
  }
  db.transaction(t => {
    const tx = t as unknown as Db;
    const clash = tx
      .select()
      .from(answer)
      .where(and(eq(answer.workDate, workDate), lt(answer.startAt, new Date(end)), gt(answer.endAt, new Date(start))))
      .get();
    if (clash) {
      const when = formatRange(clash.startAt.getTime(), clash.endAt.getTime(), timezone);
      throw new Refused(`You already filled in ${when}. Change or clear that first.`);
    }
    saveBlock(tx, workDate, block, now);
  });
}
