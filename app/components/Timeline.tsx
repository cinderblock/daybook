import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from 'react-aria-components';

import { MINUTE, formatRange, formatTime } from '../../src/time.ts';
import { type Mark, type Timeline as Data, jobName } from '../../src/timeline.ts';

const PX_PER_MINUTE = 2;
const LABEL_SPACE = 3;
const PLACE_COLORS = 5;

/** One line for what was recorded and one for where, to scale, with the points of interest beside them. */
export function Timeline({
  timeline,
  timezone,
  live,
  onPick,
}: {
  timeline: Data;
  timezone: string;
  /** The day hasn't been reviewed, so what isn't matched to a job may still be work. */
  live: boolean;
  onPick: (mark: Mark) => void;
}) {
  const y = (t: number) => ((t - timeline.start) / MINUTE) * PX_PER_MINUTE;
  const height = y(timeline.end);
  const { list, tops, bottom } = useSpacedLabels(timeline.marks.map(m => y(m.start)));

  return (
    <>
      <ul className="key">
        <li>
          <i className="work" /> Work
        </li>
        <li>
          <i className="gap" /> Gap
        </li>
        <li>
          <i className="personal" /> {live ? 'Not work, or not sorted' : 'Not work'}
        </li>
        <li>
          <i className="travel" /> Traveling
        </li>
      </ul>
      <div className="timeline" style={{ height: Math.max(height, bottom) }}>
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
    </>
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
        {time} On the calendar: {mark.text}
      </>
    );
  if (mark.kind === 'answer' || mark.kind === 'event') {
    return (
      <Button className="pick" onPress={() => onPick(mark)}>
        {time} {mark.kind === 'event' && 'On the calendar: '}
        {mark.text} <u>{mark.kind === 'event' ? 'Fill in' : 'Change'}</u>
        {mark.also?.map(a => (
          <span key={a.job} className="also">
            Also recorded: {jobName(a.job)}, {a.minutes} min
          </span>
        ))}
      </Button>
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
