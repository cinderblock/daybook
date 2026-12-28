import { Alert, Button, Drawer, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useId, useState } from 'react';
import { Label, TextArea, TextField } from 'react-aria-components';
import { useFetcher } from 'react-router';

import { formatDuration, formatRange } from '../../src/time.ts';
import type { UsualWorkout, WorkoutForm as Draft, WorkoutView } from '../../src/workouts.ts';
import type { Result } from '../routes/day.tsx';
import { ClockField } from './fields.tsx';

interface Props {
  workDate: string;
  workouts: WorkoutView[];
  usual: UsualWorkout[];
  timezone: string;
}

export function Workouts({ workDate, workouts, usual, timezone }: Props) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const heading = useId();
  return (
    <section className="workouts" aria-labelledby={heading}>
      <Title order={3} size="h5" id={heading}>
        Workouts
      </Title>
      <ul className="lines">
        {workouts.map(w => (
          <li key={w.id}>
            <Group justify="space-between" wrap="nowrap" align="baseline">
              <Text span c="dimmed">
                {formatRange(w.start, w.end, timezone)}
              </Text>
              <span className="hours">{formatDuration(w.end - w.start)}</span>
            </Group>
            <div className="what">{w.what}</div>
            <Button
              variant="subtle"
              size="compact-sm"
              ml={-8}
              onClick={() => setDraft({ id: w.id, what: w.what, ...w.times })}
            >
              Edit<span className="sr-only"> {w.what}</span>
            </Button>
          </li>
        ))}
      </ul>
      <Group gap="xs" my="sm">
        <Button variant="default" onClick={() => setDraft({ id: '', what: '', start: '', end: '' })}>
          Add workout
        </Button>
        {/* Opens it to check the times, which are the last ones. */}
        {usual.map(u => (
          <Button key={u.what} variant="default" radius="xl" maw="100%" onClick={() => setDraft({ ...u, id: '' })}>
            <Text span inherit truncate>
              + {u.what}
            </Text>
          </Button>
        ))}
      </Group>
      <Drawer
        opened={draft !== null}
        onClose={() => setDraft(null)}
        position="bottom"
        size="auto"
        title={draft?.id ? 'Edit workout' : 'Add workout'}
        closeButtonProps={{ 'aria-label': 'Close' }}
        classNames={{ content: 'sheet' }}
      >
        {draft && <WorkoutForm draft={draft} action={`/day/${workDate}/workout`} onClose={() => setDraft(null)} />}
      </Drawer>
    </section>
  );
}

function WorkoutForm({ draft, action, onClose }: { draft: Draft; action: string; onClose: () => void }) {
  const [what, setWhat] = useState(draft.what);
  const [start, setStart] = useState(draft.start);
  const [end, setEnd] = useState(draft.end);
  const save = useFetcher<Result>();
  const busy = save.state !== 'idle';
  useEffect(() => {
    if (save.state === 'idle' && save.data?.error === null) onClose();
  }, [save.state, save.data, onClose]);
  return (
    <Stack>
      <TextField className="field" value={what} maxLength={1000} onChange={setWhat}>
        <Label>What did you do?</Label>
        <TextArea rows={3} />
      </TextField>
      <Group>
        <ClockField label="Started" value={start} onChange={setStart} />
        <ClockField label="Ended" value={end} onChange={setEnd} />
      </Group>
      {save.data?.error && (
        <Alert color="red" role="alert">
          {save.data.error}
        </Alert>
      )}
      <Group>
        <Button
          loading={busy}
          disabled={!what.trim() || !start || !end}
          onClick={() => save.submit({ intent: 'save', id: draft.id, what, start, end }, { method: 'post', action })}
        >
          Save
        </Button>
        {draft.id && (
          <Button
            variant="subtle"
            color="red"
            disabled={busy}
            onClick={() => save.submit({ intent: 'remove', id: draft.id }, { method: 'post', action })}
          >
            Remove
          </Button>
        )}
      </Group>
    </Stack>
  );
}
