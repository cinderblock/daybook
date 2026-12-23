import { MINUTE } from './time.ts';
import type { AnswerIn, SpanIn } from './timeline.ts';

/** When to ask what's going on. Pure: the clock and the day come from the caller. */

/** This long at a workplace with nothing recorded earns one nudge. */
export const QUIET = 45 * MINUTE;
/** Evidence older than this says nothing about now: the computer sending it may be asleep. */
const STALE = 20 * MINUTE;
/** A stay that ended this recently still counts as being there. */
const STILL_HERE = 5 * MINUTE;
/** A plan that ended longer ago than this isn't worth asking about any more. */
const PLAN_OVER = 30 * MINUTE;

export interface Moment {
  spans: SpanIn[];
  answers: (AnswerIn & { planned: boolean })[];
  /** Everything up to here has been reported. Null: nothing live is arriving. */
  coveredTo: number | null;
  now: number;
}

/** Since when nothing accounts for the time at the workplace someone is at now. Null: nothing to ask. */
export function quietSince({ spans, answers, coveredTo, now }: Moment): number | null {
  if (coveredTo === null || now - coveredTo > STALE) return null;
  const here = spans.find(
    s => s.kind === 'place' && s.workplace && s.start <= coveredTo && s.end >= coveredTo - STILL_HERE,
  );
  if (!here) return null;
  const known = [...spans.filter(s => s.kind === 'activity'), ...answers].filter(s => s.start <= now);
  const since = Math.max(here.start, ...known.map(s => s.end));
  return since < coveredTo ? since : null;
}

export type Nudge =
  | { kind: 'quiet'; about: number; /** What came before it. */ job: string | null }
  | { kind: 'plan'; about: number; job: string | null; note: string };

export function nudgeDue(moment: Moment, sent: { kind: Nudge['kind']; about: number; at: number }[]): Nudge | null {
  const { now, answers, spans, coveredTo } = moment;
  const later = [...answers, ...spans.filter(s => s.kind === 'activity')];
  const over = answers.find(
    a =>
      a.planned &&
      a.end <= now &&
      now - a.end < PLAN_OVER &&
      !sent.some(n => n.kind === 'plan' && n.about === a.end) &&
      !later.some(s => s.start <= now && s.end > a.end),
  );
  if (over) return { kind: 'plan', about: over.end, job: over.job, note: over.note };
  const since = quietSince(moment);
  if (since === null || coveredTo! - since < QUIET) return null;
  // One nudge per quiet stretch, even if a later report moves its start a little.
  if (sent.some(n => n.at > since)) return null;
  const last = later.filter(s => s.end <= since).sort((a, b) => b.end - a.end)[0];
  return { kind: 'quiet', about: since, job: last?.job ?? null };
}
