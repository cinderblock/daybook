import { expect, test } from 'bun:test';

import { MINUTE } from './time.ts';
import { type SpanIn, buildTimeline } from './timeline.ts';

const T = Date.UTC(2026, 0, 13, 20);
const span = (kind: SpanIn['kind'], from: number, to: number, label: string, job: string | null = null): SpanIn => ({
  kind,
  start: T + from * MINUTE,
  end: T + to * MINUTE,
  label,
  job,
  workplace: label === 'Office',
});
const mins = (t: number | null) => (t === null ? null : (t - T) / MINUTE);

test('silence at a workplace is a gap; silence at home is not', () => {
  const t = buildTimeline(
    [
      span('place', -300, 0, 'Home'),
      span('place', 0, 120, 'Office'),
      span('activity', 20, 60, 'assembly', 'Acme:Widget'),
    ],
    [],
  )!;
  const gaps = t.marks.filter(m => m.kind === 'gap').map(m => [mins(m.start), mins(m.end)]);
  expect(gaps).toEqual([
    [0, 20],
    [60, 120],
  ]);
  expect(t.marks.find(m => m.kind === 'work')!.text).toBe('Widget: assembly');
});

test('a short silence is not a gap', () => {
  const t = buildTimeline(
    [span('place', 0, 60, 'Office'), span('activity', 0, 30, 'a', 'J'), span('activity', 39, 60, 'b', 'J')],
    [],
  )!;
  expect(t.marks.some(m => m.kind === 'gap')).toBe(false);
});

test('an answer fills its gap, as work or not', () => {
  const office = [span('place', 0, 60, 'Office')];
  const gap = { start: T, end: T + 60 * MINUTE, note: 'bench' };
  const work = buildTimeline(office, [{ ...gap, job: 'Acme:Widget' }])!;
  expect(work.marks.map(m => [m.kind, m.text])).toContainEqual(['answer', 'Widget: bench']);
  expect(work.segments.map(s => s.state)).toEqual(['none', 'work', 'none']);
  expect(buildTimeline(office, [{ ...gap, job: null }])!.segments[1]!.state).toBe('personal');
});

test('an answer says what else was recorded then', () => {
  const answer = { start: T, end: T + 60 * MINUTE, job: 'Acme:Repair', note: '' };
  const also = (...spans: SpanIn[]) => buildTimeline(spans, [answer])!.marks.find(m => m.kind === 'answer')!.also;
  // Overlapping stretches count once, and only the part inside the answer counts.
  expect(
    also(
      span('activity', 10, 30, 'a', 'Acme:Website'),
      span('activity', 20, 35, 'b', 'Acme:Website'),
      span('activity', 50, 90, 'c', 'Acme:Repair'),
      span('activity', 0, 60, 'music'),
    ),
  ).toEqual([
    { job: 'Acme:Website', minutes: 25 },
    { job: 'Acme:Repair', minutes: 10 },
  ]);
  // The tail of work from just before isn't worth a flag.
  expect(also(span('activity', -30, 9, 'a', 'Acme:Website'))).toEqual([]);
});

test('work wins a minute it shares with something personal', () => {
  const t = buildTimeline([span('activity', 0, 30, 'x', null), span('activity', 10, 20, 'y', 'J')], [])!;
  expect(t.segments.map(s => s.state)).toEqual(['none', 'personal', 'work', 'personal', 'none']);
});

test('nothing recorded draws nothing', () => {
  expect(buildTimeline([span('place', 0, 60, 'Home')], [])).toBeNull();
});

test('an event is offered for the gap it is in, cut to fit', () => {
  const event = (from: number, to: number, title: string) => ({
    start: T + from * MINUTE,
    end: T + to * MINUTE,
    title,
    private: false,
  });
  const spans = [span('place', 0, 120, 'Office'), span('activity', 0, 40, 'assembly', 'Acme:Widget')];
  const calendar = [event(30, 60, 'Review'), event(115, 180, 'Dinner'), event(300, 330, 'Later')];
  const t = buildTimeline(spans, [], calendar, T + 150 * MINUTE)!;
  const gap = t.marks.find(m => m.kind === 'gap')!;
  expect(gap.events!.map(e => [e.title, mins(e.start), mins(e.end)])).toEqual([['Review', 40, 60]]);
  // One still going can't be filled in yet, and one still to come isn't shown.
  const events = t.marks.filter(m => m.kind === 'event');
  expect(events.map(m => [m.text, m.open])).toEqual([
    ['Review', true],
    ['Dinner', false],
  ]);
  expect(events[0]!.also).toEqual([{ job: 'Acme:Widget', minutes: 10 }]);
  // It adds no time by itself.
  expect(t.segments.find(s => s.state === 'gap')).toMatchObject({ start: T + 40 * MINUTE, end: T + 120 * MINUTE });

  const answer = { start: T + 40 * MINUTE, end: T + 60 * MINUTE, job: null, note: '' };
  const filled = buildTimeline(spans, [answer], calendar, T + 150 * MINUTE)!;
  expect(filled.marks.find(m => m.text === 'Review')!.open).toBe(false);
});
