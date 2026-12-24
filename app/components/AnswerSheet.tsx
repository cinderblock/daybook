import { Alert, Button, Drawer, Group, Stack } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Label, Radio, RadioGroup } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { CalendarEvent } from '../../src/calendars.ts';
import type { DayView } from '../../src/days.ts';
import { formatRange, formatTime } from '../../src/time.ts';
import { type Mark, jobName, quarterHours } from '../../src/timeline.ts';
import type { Result } from '../routes/day.tsx';
import { JobPicker } from './JobPicker.tsx';
import { HoursField, NoteField } from './fields.tsx';

export interface Target {
  start: number;
  end: number;
  answer: DayView['answers'][number] | null;
  /** Work recorded in the same time. */
  also: NonNullable<Mark['also']>;
  /** Calendar events that may say what it was. */
  events: CalendarEvent[];
}

/** Notes go to LibreHours, so a private event's name isn't put in one. */
const noteFrom = (event: CalendarEvent | undefined) => (event && !event.private ? event.title.slice(0, 500) : '');

interface Props {
  dayJobs: string[];
  /** When each camera still of the day was taken. */
  pictures: number[];
  workDate: string;
  timezone: string;
  onClose: () => void;
}

export function AnswerSheet({ target, ...props }: Props & { target: Target | null }) {
  return (
    <Drawer
      opened={target !== null}
      onClose={props.onClose}
      position="bottom"
      size="auto"
      title={target && `What was ${formatRange(target.start, target.end, props.timezone)}?`}
      closeButtonProps={{ 'aria-label': 'Close' }}
      classNames={{ content: 'sheet' }}
    >
      {target && <AnswerForm key={target.start} target={target} {...props} />}
    </Drawer>
  );
}

function AnswerForm({ target, dayJobs, pictures, workDate, timezone, onClose }: Props & { target: Target }) {
  const { answer } = target;
  const [job, setJob] = useState<string | null>(answer?.job ?? null);
  // With one event there's little to choose. With more, it could be any of them.
  const [picked, setPicked] = useState(target.events.length === 1 ? 0 : -1);
  const { start, end } = target.events[picked] ?? target;
  const [hours, setHours] = useState(answer?.job ? answer.hours : quarterHours(end - start));
  const [note, setNote] = useState(answer?.note ?? noteFrom(target.events[picked]));
  const save = useFetcher<Result>();
  useEffect(() => {
    if (save.state === 'idle' && save.data?.error === null) onClose();
  }, [save.state, save.data, onClose]);

  const seen = pictures.filter(t => t >= target.start && t < target.end);
  const submit = (values: Record<string, string | number>) =>
    save.submit({ start, end, ...values }, { method: 'post', action: `/day/${workDate}` });
  const pick = (index: number) => {
    const next = target.events[index] ?? target;
    setPicked(index);
    setHours(quarterHours(next.end - next.start));
    // Anything typed by hand stays.
    if (note === noteFrom(target.events[picked])) setNote(noteFrom(target.events[index]));
  };
  const busy = save.state !== 'idle';

  return (
    <Stack>
      {target.also.length > 0 && (
        <Alert color="yellow" title="Also recorded in this time">
          {target.also.map(a => (
            <div key={a.job}>
              {jobName(a.job)}, {a.minutes} min
            </div>
          ))}
          Both count toward the day. If that's too much, lower the hours here or on the other job.
        </Alert>
      )}
      {seen.length > 0 && (
        <ul className="stills" aria-label="Camera pictures" tabIndex={0}>
          {seen.map(t => (
            <li key={t}>
              <img src={`/day/${workDate}/still/${t}`} alt={`The camera at ${formatTime(t, timezone)}`} />
              <time>{formatTime(t, timezone)}</time>
            </li>
          ))}
        </ul>
      )}
      {target.events.some(e => e.start !== target.start || e.end !== target.end) && (
        <RadioGroup className="field" value={String(picked)} onChange={v => pick(Number(v))} orientation="horizontal">
          <Label>On the calendar</Label>
          <div className="chips">
            {target.events.map((e, i) => (
              <Radio key={i} value={String(i)} className="chip">
                {e.title} <small>{formatRange(e.start, e.end, timezone)}</small>
              </Radio>
            ))}
            <Radio value="-1" className="chip">
              All of it <small>{formatRange(target.start, target.end, timezone)}</small>
            </Radio>
          </div>
        </RadioGroup>
      )}
      <JobPicker value={job} dayJobs={dayJobs} workDate={workDate} onChange={setJob} />
      <HoursField value={hours} min={0.25} onChange={setHours} />
      <NoteField value={note} max={500} onChange={setNote} />
      {save.data?.error && (
        <Alert color="red" role="alert">
          {save.data.error}
        </Alert>
      )}
      <Group>
        <Button disabled={!job} loading={busy} onClick={() => submit({ intent: 'answer', job: job!, hours, note })}>
          Add {hours} h
        </Button>
        <Button variant="default" disabled={busy} onClick={() => submit({ intent: 'answer', job: '', hours: 0, note })}>
          Not work
        </Button>
        {answer && (
          <Button variant="subtle" disabled={busy} onClick={() => submit({ intent: 'clear' })}>
            Clear answer
          </Button>
        )}
      </Group>
    </Stack>
  );
}
