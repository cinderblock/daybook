import { Alert, Button, Drawer, Group, Stack } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useFetcher } from 'react-router';

import type { DayView } from '../../src/days.ts';
import { formatRange } from '../../src/time.ts';
import { quarterHours } from '../../src/timeline.ts';
import type { Result } from '../routes/day.tsx';
import { JobPicker } from './JobPicker.tsx';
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
  const save = useFetcher<Result>();
  useEffect(() => {
    if (save.state === 'idle' && save.data?.error === null) onClose();
  }, [save.state, save.data, onClose]);

  const submit = (values: Record<string, string | number>) =>
    save.submit({ start: target.start, end: target.end, ...values }, { method: 'post' });
  const busy = save.state !== 'idle';

  return (
    <Stack>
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
