import { Alert, Anchor, Button, Text, Title } from '@mantine/core';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { DayView } from '../../src/days.ts';
import { formatDate } from '../../src/time.ts';
import type { Mark } from '../../src/timeline.ts';
import { LABELS } from '../../src/views.ts';
import type { DayData } from '../day.server.ts';
import type { Result, Shared } from '../routes/day.tsx';
import type { clientLoader } from '../routes/day.view.ts';
import { AnswerSheet, type Target } from './AnswerSheet.tsx';
import { Food } from './Food.tsx';
import { JotSheet, type JotTarget } from './Jots.tsx';
import { LineList } from './LineList.tsx';
import { Night } from './Night.tsx';
import { Sorting } from './Sorting.tsx';
import { Timeline, TimelineKey } from './Timeline.tsx';
import { Workouts } from './Workouts.tsx';

/** How far away the end of the feed is when the next day starts loading. */
const AHEAD = '1500px 0px';

interface Props {
  date: string;
  /** What came with the page. Null: load it. */
  initial: DayData | null;
  /** When a calendar event to open starts. */
  event: number;
  shared: Shared;
  isFirst: boolean;
  isLast: boolean;
  /** The day beside this one is about to be needed. */
  onNear: (date: string) => void;
}

export function Day({ date, initial, event, shared, isFirst, isLast, onNear }: Props) {
  const { data, failed, reload } = useDay(date, initial);
  const top = useNear(isFirst ? data?.day.previous : null, onNear);
  const bottom = useNear(isLast ? data?.day.next : null, onNear);
  const heading = useId();
  return (
    <section className="day" id={`day-${date}`} data-date={date} aria-labelledby={heading}>
      <div ref={top} />
      {data ? (
        <DayBody data={data} event={event} shared={shared} heading={heading} />
      ) : (
        <header className="day-head">
          <Title order={2} size="h4" id={heading}>
            {formatDate(date)} <small>{date}</small>
          </Title>
          {failed ? (
            <Text size="sm">
              Couldn't load.{' '}
              <Button variant="default" size="compact-sm" onClick={reload}>
                Try again
              </Button>
            </Text>
          ) : (
            <Text size="sm">Loading…</Text>
          )}
        </header>
      )}
      <div ref={bottom} />
    </section>
  );
}

/** A day's data, refreshed after any change and when the app comes back into view. */
function useDay(date: string, initial: DayData | null) {
  const { load, data: loaded, state } = useFetcher<typeof clientLoader>({ key: `day-${date}` });
  const url = `/day/${date}/view`;
  const missing = initial === null;
  // A refresh that fails leaves what was there.
  const [last, setLast] = useState<DayData | null>(null);
  if (loaded && loaded !== last) setLast(loaded);
  useEffect(() => {
    if (missing) void load(url);
    const refresh = () => document.visibilityState === 'visible' && void load(url);
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [load, url, missing]);
  return {
    data: loaded ?? last ?? initial,
    failed: loaded === null && state === 'idle',
    reload: () => void load(url),
  };
}

/** Marks an end of the feed, and asks for the day past it as it comes near. */
function useNear(date: string | null | undefined, onNear: (date: string) => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!date) return;
    const observer = new IntersectionObserver(entries => entries.some(e => e.isIntersecting) && onNear(date), {
      rootMargin: AHEAD,
    });
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [date, onNear]);
  return ref;
}

function targetOf(mark: Mark, answers: DayView['answers']): Target {
  const { start, end, kind, text, also = [], events = [] } = mark;
  return {
    start,
    end: end!,
    answer: (kind === 'answer' && answers.find(a => a.start === start)) || null,
    also,
    events: kind === 'event' ? [{ start, end: end!, title: text, private: mark.private! }] : events,
  };
}

function DayBody({ data, event, shared, heading }: { data: DayData; event: number; shared: Shared; heading: string }) {
  const { day, shown, hidesTodo, night, asleep, pictures, meals, workouts, clock, timesheetUrl, sorting } = data;
  const { workDate, lines } = day;
  const { timezone, hasAssistant, usual, usualWorkouts, autoSort } = shared;
  const [target, setTarget] = useState<Target | null>(() => {
    const mark = day.timeline?.marks.find(m => m.kind === 'event' && m.open && m.start === event);
    return mark ? targetOf(mark, day.answers) : null;
  });
  const [jot, setJot] = useState<JotTarget | null>(null);
  const closeJot = useCallback(() => setJot(null), []);
  const [open, setOpen] = useState(false);
  const details = useId();
  const send = useFetcher<Result>();
  const gaps = day.timeline?.marks.filter(m => m.kind === 'gap').length ?? 0;
  const notes = day.timeline?.marks.filter(m => m.kind === 'jot').length ?? 0;
  const total = lines.reduce((sum, l) => sum + l.hours, 0);
  const unsent = lines.filter(l => !l.sent).reduce((sum, l) => sum + l.hours, 0);
  const problems = lines.filter(l => l.problem).length;
  const calories = meals.reduce((sum, m) => sum + (m.calories ?? 0), 0);
  const unsorted = sorting?.filter(s => s.kind === null).length ?? 0;
  const hours = shown.includes('work');
  const food = shown.includes('food');
  const exercise = shown.includes('workouts');
  const sessions = workouts.length > 0 && `${workouts.length} ${workouts.length === 1 ? 'workout' : 'workouts'}`;
  const facts = [
    hours && `${total} h`,
    gaps > 0 && `${gaps} ${gaps === 1 ? 'gap' : 'gaps'} to fill`,
    notes > 0 && `${notes} ${notes === 1 ? 'note' : 'notes'} to sort`,
    !hours && sessions,
    !hours && calories > 0 && `${calories.toLocaleString('en-US')} kcal`,
  ].filter(Boolean);
  const lists = new Intl.ListFormat('en-US').format(
    [hours && 'hours', food && 'food', exercise && 'workouts'].filter(l => l !== false),
  );
  // With only lists to see, there's no timeline to fold them away for.
  const onlyLists = shown.every(l => l === 'food' || l === 'workouts');
  const folds = lists !== '' && !onlyLists;
  // What's folded away on a phone, in a line.
  const summary = [
    lines.length > 0 && `${lines.length} ${lines.length === 1 ? 'job' : 'jobs'}`,
    problems > 0 && `${problems} not sent`,
    calories > 0 && `${calories.toLocaleString('en-US')} kcal`,
    sessions,
    unsorted > 0 && `${unsorted} to sort`,
  ].filter(Boolean);

  return (
    <>
      <header className="day-head">
        <div>
          <Title order={2} size="h4" id={heading}>
            {formatDate(workDate)} <small>{workDate}</small>
          </Title>
          <Text size="sm" fw={600}>
            {facts.join(', ')}
            {hidesTodo && (
              <Text span inherit fw={400} c="dimmed">
                {facts.length > 0 && ' · '}To-dos hidden
              </Text>
            )}
          </Text>
        </div>
        {unsent > 0 && (
          <send.Form method="post" action={`/day/${workDate}`}>
            <Button type="submit" name="intent" value="send" px="sm" loading={send.state !== 'idle'}>
              Send {unsent} h<span className="sr-only"> to LibreHours</span>
            </Button>
          </send.Form>
        )}
      </header>
      <div className="day-alerts">
        {send.data?.error && (
          <Alert color="red" role="alert">
            {send.data.error}
          </Alert>
        )}
        {day.warnings.length > 0 && (
          <Alert color="yellow" title="Some of this day couldn't be read">
            {day.warnings.map(w => (
              <div key={w}>{w}</div>
            ))}
          </Alert>
        )}
      </div>
      <div className="columns" data-only-lists={onlyLists || undefined}>
        <div className="details">
          {folds && (
            <AriaButton className="unfold" aria-expanded={open} aria-controls={details} onPress={() => setOpen(!open)}>
              <b>{lists[0]!.toUpperCase() + lists.slice(1)}</b> <span>{summary.join(', ')}</span>
              <i aria-hidden>{open ? '−' : '+'}</i>
            </AriaButton>
          )}
          <div id={details} className="folded" data-open={open || !folds || undefined}>
            {hours && (
              <section aria-label="Hours">
                <LineList workDate={workDate} lines={lines} timesheetUrl={timesheetUrl} />
                <Text size="sm" c="dimmed" mt="xs">
                  Hours arrive as drafts.{' '}
                  <Anchor href={timesheetUrl} inherit>
                    Submit them in LibreHours
                  </Anchor>
                </Text>
              </section>
            )}
            {food && (
              <Food
                workDate={workDate}
                meals={meals}
                usual={usual}
                clock={clock}
                timezone={timezone}
                hasAssistant={hasAssistant}
              />
            )}
            {exercise && <Workouts workDate={workDate} workouts={workouts} usual={usualWorkouts} timezone={timezone} />}
            {sorting && sorting.length > 0 && <Sorting workDate={workDate} items={sorting} auto={autoSort} />}
            {day.timeline && !onlyLists && <TimelineKey live={day.live} shown={shown} />}
          </div>
        </div>
        {!onlyLists && (
          <section className="when" aria-label="Timeline">
            <Night workDate={workDate} night={night} showsSleep={shown.includes('sleep')} timezone={timezone} />
            {day.timeline ? (
              <Timeline
                timeline={day.timeline}
                asleep={asleep}
                timezone={timezone}
                onPick={mark => {
                  if (mark.kind === 'jot') setJot({ id: mark.jot!, at: mark.start, text: mark.text });
                  else setTarget(targetOf(mark, day.answers));
                }}
              />
            ) : (
              <Text className="empty">
                {shown.length === LABELS.length ? 'Nothing was recorded this day.' : 'Nothing to show in this view.'}
              </Text>
            )}
          </section>
        )}
      </div>
      <AnswerSheet
        target={target}
        pictures={pictures}
        dayJobs={lines.map(l => l.job)}
        workDate={workDate}
        timezone={timezone}
        onClose={() => setTarget(null)}
      />
      <JotSheet jot={jot} workDate={workDate} timezone={timezone} hasAssistant={hasAssistant} onClose={closeJot} />
    </>
  );
}
