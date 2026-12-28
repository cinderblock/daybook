import { Anchor, Button, Container, Drawer, Text } from '@mantine/core';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link, useFetcher, useNavigate } from 'react-router';

import { formatDate } from '../../src/time.ts';
import { labelsOf, parseView } from '../../src/views.ts';
import type { DayData } from '../day.server.ts';
import type { loader as gapLoader } from '../routes/day.gap.ts';
import type { Shared } from '../routes/day.tsx';
import { Day } from './Day.tsx';
import { FillBox } from './FillBox.tsx';
import { ViewBar } from './ViewBar.tsx';

/** About as tall as a day's sticky heading. The day under it is the one being looked at. */
const HEADING = 80;

/** Every day in one scroll, oldest at the top. It starts with one, and more load as either end comes near. */
export function Feed({
  first,
  shared,
  calendarProblem,
  captureProblem,
  event,
}: {
  first: DayData;
  shared: Shared;
  calendarProblem: boolean;
  captureProblem: boolean;
  event: number;
}) {
  const start = first.day.workDate;
  const [dates, setDates] = useState([start]);
  const { feed, current } = useScrollPosition(start);
  const work = labelsOf(parseView(shared.view)).includes('work');
  const [filling, setFilling] = useState({ open: false, date: start });
  const add = useCallback((date: string) => setDates(old => (old.includes(date) ? old : [...old, date].sort())), []);

  return (
    <Container size="lg" className="page">
      <h1 className="sr-only">Days</h1>
      <div className="feed" ref={feed}>
        {dates.map((date, i) => (
          <Day
            key={date}
            date={date}
            initial={date === start ? first : null}
            event={date === start ? event : 0}
            shared={shared}
            isFirst={i === 0}
            isLast={i === dates.length - 1}
            onNear={add}
          />
        ))}
      </div>
      <nav className="bar" aria-label="Days">
        {calendarProblem && (
          <Text size="sm" role="alert">
            <b>Calendar events may be missing.</b>{' '}
            <Anchor component={Link} to="/now#calendars" inherit>
              Check calendars
            </Anchor>
          </Text>
        )}
        {captureProblem && (
          <Text size="sm" role="alert">
            <b>Captures may be missing.</b> Daybook hasn't been able to read idea-du-jour for over 30 minutes.
          </Text>
        )}
        {/* For accounting for time, which isn't what a view without work is for. */}
        {work && (
          <div className="bar-buttons">
            <Button variant="default" px="xs" component={Link} to="/now">
              Check in
            </Button>
            {shared.hasAssistant && (
              <Button px="xs" onClick={() => setFilling({ open: true, date: current })}>
                What happened?
              </Button>
            )}
            <GapButtons current={current} />
          </div>
        )}
        <ViewBar view={shared.view} />
      </nav>
      {shared.hasAssistant && (
        // Kept, so closing it by accident doesn't lose what was typed.
        <Drawer
          keepMounted
          opened={filling.open}
          onClose={() => setFilling(f => ({ ...f, open: false }))}
          position="bottom"
          size="auto"
          title={`${formatDate(filling.date)} ${filling.date}`}
          closeButtonProps={{ 'aria-label': 'Close' }}
          classNames={{ content: 'sheet' }}
        >
          <FillBox
            key={filling.date}
            workDate={filling.date}
            timezone={shared.timezone}
            example="lunch till 1:30, then fixed the printer"
          />
        </Drawer>
      )}
    </Container>
  );
}

/** Jump to the nearest day with something left to fill in. */
function GapButtons({ current }: { current: string }) {
  const find = useFetcher<typeof gapLoader>();
  const navigate = useNavigate();
  const { data } = find;
  const handled = useRef<typeof data>(undefined);
  useEffect(() => {
    // Once per answer, whatever else changes.
    if (!data?.date || handled.current === data) return;
    handled.current = data;
    const loaded = document.getElementById(`day-${data.date}`);
    if (loaded) loaded.scrollIntoView();
    else void navigate(`/day/${data.date}`);
  }, [data, navigate]);
  const go = (toward: 'earlier' | 'later') => void find.load(`/day/${current}/gap?toward=${toward}`);
  return (
    <>
      <Button variant="default" px="xs" aria-label="Earlier day with a gap" onClick={() => go('earlier')}>
        ↑ Gap
      </Button>
      <Button variant="default" px="xs" aria-label="Later day with a gap" onClick={() => go('later')}>
        ↓ Gap
      </Button>
      <span className="bar-note" role="status">
        {find.state === 'idle' && data && !data.date && `No ${data.toward} gaps`}
      </span>
    </>
  );
}

/**
 * Which day is being looked at, kept in the address too. Also holds that day still while days above it load or change:
 * not every browser does that by itself, so `.feed` turns the browser's own version off and this does it everywhere.
 */
function useScrollPosition(start: string) {
  const feed = useRef<HTMLDivElement>(null);
  const [current, setCurrent] = useState(start);
  useLayoutEffect(() => {
    const el = feed.current!;
    window.scrollTo(0, 0);
    const topOf = (d: HTMLElement) => d.getBoundingClientRect().top + window.scrollY;
    let day = el.firstElementChild as HTMLElement;
    let top = topOf(day);

    const look = () => {
      const days = [...el.children] as HTMLElement[];
      const next = days.find(d => d.getBoundingClientRect().bottom > HEADING) ?? days.at(-1)!;
      top = topOf(next);
      if (next === day) return;
      day = next;
      const date = day.dataset.date!;
      setCurrent(date);
      // Not a navigation: nothing needs loading. Reloading, or coming back, opens this day.
      window.history.replaceState(window.history.state, '', `/day/${date}`);
    };
    // Always before looking: a scroll can come between a day appearing above and the observer hearing of it.
    const hold = () => {
      const moved = topOf(day) - top;
      if (moved) window.scrollBy({ top: moved, behavior: 'instant' });
      look();
    };
    const observer = new ResizeObserver(hold);
    observer.observe(el);
    window.addEventListener('scroll', hold, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener('scroll', hold);
    };
  }, []);
  return { feed, current };
}
