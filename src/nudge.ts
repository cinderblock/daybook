import type { CalendarEvent } from './calendars.ts';
import { MINUTE } from './time.ts';
import { type AnswerIn, MIN_GAP, type SpanIn } from './timeline.ts';

/** When to ask what's going on. Pure: the clock and the day come from the caller. */

/** This long at a workplace with nothing recorded earns one nudge. */
export const QUIET = 45 * MINUTE;
/** Evidence older than this says nothing about now: the computer sending it may be asleep. */
const STALE = 20 * MINUTE;
/** A stay that ended this recently still counts as being there. */
const STILL_HERE = 5 * MINUTE;
/** A plan or event that ended longer ago than this isn't worth asking about any more. */
const LONG_OVER = 30 * MINUTE;

export interface Moment {
  spans: SpanIn[];
  answers: (AnswerIn & { planned: boolean })[];
  events: CalendarEvent[];
  /** When something was written about the time before it, still to be sorted. */
  said: number[];
  /** Everything up to here has been reported. Null: nothing live is arriving. */
  coveredTo: number | null;
  now: number;
}

/** The stay at a workplace that's going on now. Null: somewhere else, or there's no knowing. */
function stay({ spans, coveredTo, now }: Moment): SpanIn | null {
  if (coveredTo === null || now - coveredTo > STALE) return null;
  return (
    spans.find(s => s.kind === 'place' && s.workplace && s.start <= coveredTo && s.end >= coveredTo - STILL_HERE) ??
    null
  );
}

/** Since when nothing accounts for the time at the workplace someone is at now. Null: nothing to ask. */
export function quietSince(moment: Moment): number | null {
  const { spans, answers, events, said, coveredTo, now } = moment;
  const here = stay(moment);
  if (!here) return null;
  const known = [...spans.filter(s => s.kind === 'activity'), ...answers, ...events].filter(s => s.start <= now);
  const since = Math.max(here.start, ...said, ...known.map(s => s.end));
  return since < coveredTo! ? since : null;
}

/** An event that just ended here and left a gap nobody has filled in. */
function eventOver(moment: Moment): CalendarEvent | null {
  const { spans, answers, events, coveredTo, now } = moment;
  const here = stay(moment);
  if (!here) return null;
  const known = [...spans.filter(s => s.kind === 'activity'), ...answers].sort((a, b) => a.start - b.start);
  const leavesGap = (e: CalendarEvent) => {
    let from = Math.max(e.start, here.start);
    for (const s of known) {
      if (Math.min(s.start, e.end) - from >= MIN_GAP) return true;
      from = Math.max(from, s.end);
    }
    return e.end - from >= MIN_GAP;
  };
  return events.find(e => e.end <= coveredTo! && now - e.end < LONG_OVER && leavesGap(e)) ?? null;
}

export type Nudge =
  | { kind: 'quiet'; about: number; /** What came before it. */ job: string | null }
  | { kind: 'plan'; about: number; job: string | null; note: string }
  | { kind: 'event'; about: number; event: CalendarEvent }
  | { kind: 'unsent'; about: number; /** The oldest first. */ days: string[] };

export function nudgeDue(moment: Moment, sent: { kind: Nudge['kind']; about: number; at: number }[]): Nudge | null {
  const { now, answers, spans, coveredTo } = moment;
  const later = [...answers, ...spans.filter(s => s.kind === 'activity')];
  const over = answers.find(
    a =>
      a.planned &&
      a.end <= now &&
      now - a.end < LONG_OVER &&
      !sent.some(n => n.kind === 'plan' && n.about === a.end) &&
      !later.some(s => s.start <= now && s.end > a.end),
  );
  if (over) return { kind: 'plan', about: over.end, job: over.job, note: over.note };
  const event = eventOver({
    ...moment,
    events: moment.events.filter(e => !sent.some(n => n.kind === 'event' && n.about === e.end)),
  });
  if (event) return { kind: 'event', about: event.end, event };
  const since = quietSince(moment);
  if (since === null || coveredTo! - since < QUIET) return null;
  // One nudge per quiet stretch, even if a later report moves its start a little.
  if (sent.some(n => n.kind !== 'unsent' && n.at > since)) return null;
  const last = later.filter(s => s.end <= since).sort((a, b) => b.end - a.end)[0];
  return { kind: 'quiet', about: since, job: last?.job ?? null };
}
