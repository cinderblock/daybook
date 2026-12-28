import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from 'react-aria-components';

import type { Stretch } from '../../src/sleep.ts';
import { MINUTE, formatRange, formatTime } from '../../src/time.ts';
import { type Mark, type Timeline as Data, jobName } from '../../src/timeline.ts';
import type { Label } from '../../src/views.ts';

const PX_PER_MINUTE = 2;
const LABEL_SPACE = 3;
const PLACE_COLORS = 5;

/** One line for what was recorded and one for where, to scale, with the points of interest beside them. */
export function Timeline({
  timeline,
  asleep,
  timezone,
  onPick,
}: {
  timeline: Data;
  asleep: Stretch[];
  timezone: string;
  onPick: (mark: Mark) => void;
}) {
  const y = (t: number) => ((t - timeline.start) / MINUTE) * PX_PER_MINUTE;
  const height = y(timeline.end);
  const { list, tops, bottom } = useSpacedLabels(timeline.marks.map(m => y(m.start)));

  return (
    <div className="timeline" style={{ height: Math.max(height, bottom) }}>
      {asleep.map(s => (
        <div key={s.start} className="asleep" style={{ top: y(s.start), height: y(s.end) - y(s.start) }} aria-hidden />
      ))}
      <div className="rail recorded" style={{ height }} aria-hidden>
        {timeline.segments
          .filter(s => s.state !== 'none')
          .map(s => (
            <i key={s.start} className={s.state} style={{ top: y(s.start), height: y(s.end) - y(s.start) }} />
          ))}
      </div>
      <div className="rail where" style={{ height }} aria-hidden>
        {timeline.places.map(p => {
          const h = y(p.end) - y(p.start);
          return (
            <i
              key={p.start}
              className={p.color === null ? 'travel' : `place-${p.color % PLACE_COLORS}`}
              style={{ top: y(p.start), height: h }}
            >
              {p.color !== null && h > 7 * p.label.length + 8 && <span>{p.label}</span>}
            </i>
          );
        })}
      </div>
      <ol ref={list}>
        {timeline.marks.map((m, i) => (
          <li key={`${m.kind}-${m.start}`} className={`mark-${m.kind}`} style={{ top: tops[i] }}>
            <MarkLabel mark={m} timezone={timezone} onPick={onPick} />
          </li>
        ))}
      </ol>
    </div>
  );
}

/** What the colors mean. `live`: the day hasn't been reviewed, so what isn't matched to a job may still be work. */
export function TimelineKey({ live, shown }: { live: boolean; shown: readonly Label[] }) {
  const colors: [className: string, meaning: string, label?: Label][] = [
    ['work', 'Work', 'work'],
    ['gap', 'Gap', 'work'],
    ['personal', live ? 'Not work, or not sorted' : 'Not work', 'personal'],
    ['workout', 'Workout', 'workouts'],
    ['travel', 'Traveling', 'places'],
    ['asleep', 'Asleep', 'sleep'],
    ['skipped', 'Skipped'],
  ];
  return (
    <ul className="key">
      {colors
        .filter(([, , label]) => !label || shown.includes(label))
        .map(([className, meaning]) => (
          <li key={className}>
            <i className={className} /> {meaning}
          </li>
        ))}
    </ul>
  );
}

function MarkLabel({ mark, timezone, onPick }: { mark: Mark; timezone: string; onPick: (mark: Mark) => void }) {
  const time = (
    <time>{mark.end === null ? formatTime(mark.start, timezone) : formatRange(mark.start, mark.end, timezone)}</time>
  );
  if (mark.kind === 'gap') {
    return (
      <Button className="pick" onPress={() => onPick(mark)}>
        {time} <b>Gap, {Math.round((mark.end! - mark.start) / MINUTE)} min.</b> What was this?
      </Button>
    );
  }
  if (mark.kind === 'event' && !mark.open)
    return (
      <>
        {time} Calendar: {mark.text}
      </>
    );
  if (mark.kind === 'answer' || mark.kind === 'event') {
    return (
      <Button className="pick" onPress={() => onPick(mark)}>
        {time} {mark.kind === 'event' && 'Calendar: '}
        {mark.text} <u>{mark.kind === 'event' ? 'Fill in' : 'Change'}</u>
        {mark.also?.map(a => (
          <span key={a.job} className="also">
            Also recorded: {jobName(a.job)}, {a.minutes} min
          </span>
        ))}
      </Button>
    );
  }
  if (mark.kind === 'jot') {
    return (
      <Button className="pick" onPress={() => onPick(mark)}>
        {time} <b>To sort:</b> {mark.text}
      </Button>
    );
  }
  if (mark.kind === 'workout') {
    return (
      <span className="clamped">
        {time} <b>Workout:</b> {mark.text}
      </span>
    );
  }
  if (mark.kind === 'capture') {
    const { kind, url } = mark.capture!;
    return (
      <a className="capture clamped" href={url} target="_blank" rel="noreferrer">
        {time} <span className="kind">{kind}:</span> {mark.text}
      </a>
    );
  }
  return (
    <>
      {time} {mark.kind === 'place' ? <b>{mark.text}</b> : mark.text}
    </>
  );
}

/** Each label sits at its time, or just under the one above when they'd touch. */
function useSpacedLabels(wanted: number[]) {
  const list = useRef<HTMLOListElement>(null);
  const [layout, setLayout] = useState({ tops: wanted, bottom: 0 });
  const key = wanted.join();
  useLayoutEffect(() => {
    const ol = list.current!;
    const place = () => {
      let bottom = -LABEL_SPACE;
      const tops = [...ol.children].map((li, i) => {
        const top = Math.max(wanted[i]!, bottom + LABEL_SPACE);
        bottom = top + (li as HTMLElement).offsetHeight;
        return top;
      });
      setLayout({ tops, bottom });
    };
    place();
    // Width changes rewrap the labels.
    const observer = new ResizeObserver(place);
    observer.observe(ol);
    return () => observer.disconnect();
    // `key` stands for `wanted`, which is a new array each render.
  }, [key]);
  return { list, ...layout };
}
