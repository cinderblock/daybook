import type { CalendarEvent } from './calendars.ts';
import { MINUTE } from './time.ts';

/** One day as two lines: what was recorded, and where. Pure, so it can be tested without a database. */

export interface SpanIn {
  kind: 'activity' | 'place' | 'travel';
  start: number;
  end: number;
  label: string;
  job: string | null;
  workplace: boolean;
}

export interface AnswerIn {
  start: number;
  end: number;
  job: string | null;
  note: string;
}

/** Something jotted down in another app. It says someone was there, not what the time went to. */
export interface CaptureIn {
  at: number;
  kind: string;
  text: string;
  url: string;
}

/** What someone wrote about their time, still to be sorted into jobs. */
export interface JotIn {
  id: string;
  at: number;
  text: string;
}

export interface WorkoutIn {
  id: string;
  start: number;
  end: number;
  what: string;
}

export type State = 'work' | 'personal' | 'workout' | 'gap' | 'none';
export interface Segment {
  start: number;
  end: number;
  state: State;
}
export interface Place {
  start: number;
  end: number;
  label: string;
  /** 0 for a workplace, then one per other place in order of first appearance; null for travel. */
  color: number | null;
}
export interface Mark {
  start: number;
  /** Null for a moment, such as arriving somewhere. */
  end: number | null;
  kind: 'work' | 'personal' | 'workout' | 'gap' | 'answer' | 'place' | 'event' | 'capture' | 'jot';
  text: string;
  /** On a capture: what it was filed as, and where it opens. */
  capture?: { kind: string; url: string };
  /** On a jot: its id. */
  jot?: string;
  /** On a gap: the calendar events in it, cut to fit. */
  events?: CalendarEvent[];
  /** On an event: marked private in the calendar. */
  private?: boolean;
  /** On an event: it's over, and nothing filled in covers any of it. */
  open?: boolean;
  /** On an answer or an open event: jobs with recorded work in the same time, whose hours count as well. */
  also?: { job: string; minutes: number }[];
}
export interface Timeline {
  start: number;
  end: number;
  segments: Segment[];
  places: Place[];
  marks: Mark[];
}

/** Silence shorter than this isn't worth a question. */
export const MIN_GAP = 10 * MINUTE;
/** Blocks this close together read as one. */
const BRIDGE = 6 * MINUTE;
const PADDING = 6 * MINUTE;
const MAX_LABELS = 3;
/** One prompt can be recorded as ten minutes. Less than that is the tail of work from just before the answer. */
const MIN_OVERLAP = 10;

const floor = (t: number) => Math.floor(t / MINUTE) * MINUTE;
export const jobName = (job: string) => job.slice(job.lastIndexOf(':') + 1);
const overlap = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

export function buildTimeline(
  spans: SpanIn[],
  answers: AnswerIn[],
  calendar: CalendarEvent[] = [],
  now = Infinity,
  captures: CaptureIn[] = [],
  jots: JotIn[] = [],
  workouts: WorkoutIn[] = [],
): Timeline | null {
  // What's still to come hasn't happened.
  const events = calendar.filter(e => e.start <= now);
  const activity = spans.filter(s => s.kind === 'activity' && s.end > s.start);
  const where = spans.filter(s => s.kind !== 'activity').sort((a, b) => a.start - b.start);
  const moments = [...captures, ...jots].map(({ at }) => ({ start: at, end: at }));
  // A night at home runs to the end of the day; only activity, moves and time at work are worth drawing.
  const drawn = [
    ...activity,
    ...where.filter(s => s.kind === 'travel' || s.workplace),
    ...answers,
    ...workouts,
    ...events,
    ...moments,
  ];
  if (drawn.length === 0) return null;
  const start = floor(Math.min(...drawn.map(s => s.start))) - PADDING;
  const end = floor(Math.max(...drawn.map(s => s.end))) + PADDING;

  const stateAt = (t: number): State => {
    const at = (s: { start: number; end: number }) => s.start < t + MINUTE && s.end > t;
    const answer = answers.find(at);
    if (answer) return answer.job ? 'work' : 'personal';
    const active = activity.filter(at);
    if (active.some(s => s.job)) return 'work';
    if (workouts.some(at)) return 'workout';
    if (active.length > 0) return 'personal';
    return where.some(s => s.workplace && at(s)) ? 'gap' : 'none';
  };

  const segments: Segment[] = [];
  for (let t = start; t < end; t += MINUTE) {
    const state = stateAt(t);
    const last = segments.at(-1);
    if (last?.state === state) last.end = t + MINUTE;
    else segments.push({ start: t, end: t + MINUTE, state });
  }
  for (const s of segments) if (s.state === 'gap' && s.end - s.start < MIN_GAP) s.state = 'none';

  const marks: Mark[] = answers.map(a => ({
    start: a.start,
    end: a.end,
    kind: 'answer',
    text: a.job ? [jobName(a.job), a.note].filter(Boolean).join(': ') : ['Not work', a.note].filter(Boolean).join(': '),
    also: alsoRecorded(activity, a),
  }));
  for (const s of segments) {
    if (s.state !== 'gap') continue;
    const inside = events
      .filter(e => overlap(e, s) >= MIN_GAP)
      .map(e => ({ ...e, start: Math.max(e.start, s.start), end: Math.min(e.end, s.end) }));
    marks.push({ start: s.start, end: s.end, kind: 'gap', text: '', events: inside });
  }
  for (const e of events) {
    const open = e.end <= now && !answers.some(a => overlap(a, e) > 0);
    marks.push({
      start: e.start,
      end: e.end,
      kind: 'event',
      text: e.title,
      private: e.private,
      open,
      also: open ? alsoRecorded(activity, e) : [],
    });
  }

  for (const { at, kind, text, url } of captures) {
    marks.push({ start: at, end: null, kind: 'capture', text, capture: { kind, url } });
  }

  for (const { id, at, text } of jots) marks.push({ start: at, end: null, kind: 'jot', text, jot: id });

  for (const { start, end, what } of workouts) marks.push({ start, end, kind: 'workout', text: what });

  const outsideAnswers = segments.filter(s => !answers.some(a => overlap(a, s) > 0));
  for (const b of bridge(outsideAnswers.filter(s => s.state === 'work'))) {
    marks.push({ ...b, kind: 'work', text: describeWork(activity, b) });
  }
  for (const b of bridge(outsideAnswers.filter(s => s.state === 'personal'))) {
    if (b.end - b.start < MIN_GAP) continue;
    marks.push({
      ...b,
      kind: 'personal',
      text: ranked(
        activity.filter(s => !s.job),
        b,
      ).join(', '),
    });
  }

  const colors = new Map<string, number>();
  const places: Place[] = [];
  for (const w of where) {
    const from = Math.max(w.start, start);
    const to = Math.min(w.end, end);
    if (to <= from) continue;
    let color: number | null = null;
    if (w.kind === 'place') {
      if (!w.workplace && !colors.has(w.label)) colors.set(w.label, colors.size + 1);
      color = w.workplace ? 0 : colors.get(w.label)!;
      if (w.start > start) marks.push({ start: w.start, end: null, kind: 'place', text: w.label });
    }
    places.push({ start: from, end: to, label: w.label, color });
  }

  // Arriving comes before what happened there.
  const arriving = (m: Mark) => (m.kind === 'place' ? -1 : 0);
  marks.sort((a, b) => a.start - b.start || arriving(a) - arriving(b));
  return { start, end, segments, places, marks };
}

/** Work recorded during a block of time, by job. Stretches that overlap count once. */
function alsoRecorded(activity: SpanIn[], block: { start: number; end: number }): { job: string; minutes: number }[] {
  const time = new Map<string, { total: number; to: number }>();
  for (const s of activity.toSorted((a, b) => a.start - b.start)) {
    if (!s.job) continue;
    const seen = time.get(s.job) ?? { total: 0, to: block.start };
    const to = Math.min(s.end, block.end);
    const added = Math.max(0, to - Math.max(s.start, seen.to));
    time.set(s.job, { total: seen.total + added, to: Math.max(seen.to, to) });
  }
  return [...time]
    .map(([job, { total }]) => ({ job, minutes: Math.round(total / MINUTE) }))
    .filter(x => x.minutes >= MIN_OVERLAP)
    .sort((a, b) => b.minutes - a.minutes);
}

function bridge(segments: Segment[]): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  for (const s of segments) {
    const last = out.at(-1);
    if (last && s.start - last.end <= BRIDGE) last.end = s.end;
    else out.push({ start: s.start, end: s.end });
  }
  return out;
}

/** Labels by how much of the block they cover, longest first. */
function ranked(spans: SpanIn[], block: { start: number; end: number }): string[] {
  const time = new Map<string, number>();
  for (const s of spans) {
    const t = overlap(s, block);
    if (t >= MINUTE) time.set(s.label, (time.get(s.label) ?? 0) + t);
  }
  const labels = [...time].sort((a, b) => b[1] - a[1]).map(([label]) => label);
  return labels.length > MAX_LABELS ? [...labels.slice(0, MAX_LABELS), `${labels.length - MAX_LABELS} more`] : labels;
}

function describeWork(activity: SpanIn[], block: { start: number; end: number }): string {
  const time = new Map<string, number>();
  for (const s of activity) if (s.job) time.set(s.job, (time.get(s.job) ?? 0) + overlap(s, block));
  return [...time]
    .filter(([, t]) => t >= MINUTE)
    .sort((a, b) => b[1] - a[1])
    .map(
      ([job]) =>
        `${jobName(job)}: ${ranked(
          activity.filter(s => s.job === job),
          block,
        ).join(', ')}`,
    )
    .join('. ');
}

/** To the nearest quarter hour, and never nothing. */
export const quarterHours = (ms: number): number => Math.max(0.25, Math.round(ms / (15 * MINUTE)) / 4);
