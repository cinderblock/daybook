import { Alert, Button, Drawer, Group, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Input, Label, Radio, RadioGroup, SearchField } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { DayView } from '../../src/days.ts';
import { formatRange } from '../../src/time.ts';
import { quarterHours } from '../../src/timeline.ts';
import type { loader as jobsLoader } from '../routes/day.jobs.ts';
import type { Result } from '../routes/day.tsx';
import { HoursField, NoteField } from './fields.tsx';

export interface Target {
  start: number;
  end: number;
  answer: DayView['answers'][number] | null;
}

interface Props {
  dayJobs: string[];
  workDate: string;
  timezone: string;
  onClose: () => void;
}

const MAX_FOUND = 8;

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

function AnswerForm({ target, dayJobs, workDate, onClose }: Props & { target: Target }) {
  const { answer } = target;
  const [job, setJob] = useState<string | null>(answer?.job ?? null);
  const [hours, setHours] = useState(answer?.job ? answer.hours : quarterHours(target.end - target.start));
  const [note, setNote] = useState(answer?.note ?? '');
  const [search, setSearch] = useState('');
  const save = useFetcher<Result>();
  const all = useFetcher<typeof jobsLoader>();
  const { load } = all;

  useEffect(() => void load(`/day/${workDate}/jobs`), [load, workDate]);
  useEffect(() => {
    if (save.state === 'idle' && save.data?.error === null) onClose();
  }, [save.state, save.data, onClose]);

  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length
    ? (all.data?.jobs ?? []).filter(j => words.every(w => j.toLowerCase().includes(w))).slice(0, MAX_FOUND)
    : dayJobs;
  // The chosen job stays in view whatever is typed next.
  const shown = job && !found.includes(job) ? [job, ...found] : found;

  const submit = (values: Record<string, string | number>) =>
    save.submit({ start: target.start, end: target.end, ...values }, { method: 'post' });
  const busy = save.state !== 'idle';

  return (
    <Stack>
      <RadioGroup className="field" value={job} onChange={setJob} orientation="horizontal">
        <Label>Job</Label>
        <div className="chips">
          {shown.map(j => (
            <Radio key={j} value={j} className="chip">
              <JobName job={j} />
            </Radio>
          ))}
        </div>
      </RadioGroup>
      <SearchField className="field" value={search} onChange={setSearch}>
        <Label>Find another job</Label>
        <Input />
      </SearchField>
      {words.length > 0 && all.data && !all.data.error && found.length === 0 && <Text size="sm">No job matches.</Text>}
      {all.data?.error && <Alert color="red">{all.data.error} Only this day's jobs are listed.</Alert>}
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
        <Button
          variant="default"
          disabled={busy}
          onClick={() => submit({ intent: 'answer', job: '', hours: 0, note: '' })}
        >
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

/** "Customer:Job" with the job first, since that's what tells them apart. */
export function JobName({ job }: { job: string }) {
  const at = job.lastIndexOf(':');
  return (
    <>
      <b>{job.slice(at + 1)}</b>
      {at > 0 && <small> {job.slice(0, at).replaceAll(':', ', ')}</small>}
    </>
  );
}
