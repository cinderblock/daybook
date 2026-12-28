import type { DayView } from './days.ts';
import { MINUTE } from './time.ts';
import type { Mark, Timeline } from './timeline.ts';

/** What to look at: each thing on a day has a label, and a view says which labels show. Pure. */

export const LABELS = ['work', 'food', 'workouts', 'sleep', 'places', 'personal'] as const;
export type Label = (typeof LABELS)[number];

/** `except` also shows labels added later; `only` leaves them out. */
export interface View {
  mode: 'only' | 'except';
  labels: Label[];
}

export const EVERYTHING: View = { mode: 'except', labels: [] };
export const SAVED: { name: string; view: View }[] = [
  { name: 'Everything', view: EVERYTHING },
  { name: 'Work', view: { mode: 'except', labels: ['food', 'workouts', 'sleep'] } },
  { name: 'Trainer', view: { mode: 'only', labels: ['food', 'workouts'] } },
];

const isLabel = (value: string): value is Label => (LABELS as readonly string[]).includes(value);

export const labelsOf = ({ mode, labels }: View): Label[] =>
  LABELS.filter(l => labels.includes(l) === (mode === 'only'));

/** As text, such as "except:food,sleep". */
export const formatView = ({ mode, labels }: View): string => `${mode}:${LABELS.filter(l => labels.includes(l))}`;

/** Anything that isn't a view shows everything. A label that no longer exists is dropped. */
export function parseView(text: unknown): View {
  const [, mode, labels] = (typeof text === 'string' && /^(only|except):([a-z,]*)$/.exec(text)) || [];
  return mode ? { mode: mode as View['mode'], labels: labels!.split(',').filter(isLabel) } : EVERYTHING;
}

/** The saved view that shows just what this one does. */
export const savedAs = (view: View) => SAVED.find(s => `${labelsOf(s.view)}` === `${labelsOf(view)}`);

/** Show a label that's hidden, or hide one that shows. */
export function toggle({ mode, labels }: View, label: Label): View {
  const next = { mode, labels: labels.includes(label) ? labels.filter(l => l !== label) : [...labels, label] };
  return savedAs(next)?.view ?? next;
}

/** Notes, captures, and calendar events can be about either, so hiding one of the two hides them. */
export const showsEither = (shown: readonly Label[]): boolean => shown.includes('work') && shown.includes('personal');

/** A day with only what's under these labels. What's left out isn't in the result at all. */
export function showDay(day: DayView, shown: readonly Label[]): DayView {
  if (LABELS.every(l => shown.includes(l))) return day;
  const work = shown.includes('work');
  const answers = day.answers.filter(a => shown.includes(a.job ? 'work' : 'personal'));
  return {
    ...day,
    answers,
    lines: work ? day.lines : [],
    warnings: work ? day.warnings : [],
    timeline: day.timeline && showTimeline(day.timeline, answers, shown),
  };
}

/** Whether something waiting for an answer, or to be sent, was left out. */
export function hidesTodo(full: DayView, shown: DayView): boolean {
  const waiting = (d: DayView) =>
    d.lines.filter(l => !l.sent).length +
    (d.timeline?.marks.filter(m => m.kind === 'gap' || m.kind === 'jot').length ?? 0);
  return waiting(full) > waiting(shown);
}

const PADDING = 6 * MINUTE;
const LABEL_OF = { work: 'work', gap: 'work', personal: 'personal', workout: 'workouts' } as const;

function showTimeline(full: Timeline, answers: DayView['answers'], shown: readonly Label[]): Timeline | null {
  const work = shown.includes('work');
  const either = showsEither(shown);
  const isShown = (m: Mark): boolean => {
    switch (m.kind) {
      case 'work':
      case 'gap':
        return work;
      case 'personal':
        return shown.includes('personal');
      case 'answer':
        return answers.some(a => a.start === m.start);
      case 'workout':
        return shown.includes('workouts');
      case 'place':
        return shown.includes('places');
      case 'event':
      case 'capture':
      case 'jot':
        return either;
    }
  };
  const marks = full.marks.filter(isShown).map(m => ({
    ...m,
    ...(m.events && { events: either ? m.events : [] }),
    ...(m.also && { also: work ? m.also : [] }),
  }));
  const segments = full.segments.filter(s => s.state !== 'none' && shown.includes(LABEL_OF[s.state]));
  const places = shown.includes('places') ? full.places : [];
  const left = [...segments, ...places, ...marks.map(m => ({ start: m.start, end: m.end ?? m.start }))];
  if (left.length === 0) return null;
  // Trimmed again, so its length doesn't tell what was left out.
  const start = Math.max(full.start, Math.min(...left.map(s => s.start)) - PADDING);
  const end = Math.min(full.end, Math.max(...left.map(s => s.end)) + PADDING);
  return { start, end, segments, places, marks };
}
