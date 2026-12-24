import { Alert, Button, Drawer, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useId, useState } from 'react';
import { Switch } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { Sorted } from '../../src/sorting.ts';
import type { SortResult } from '../routes/day.sort.ts';
import { JobName, JobPicker } from './JobPicker.tsx';

/** Today's activity and the job each is probably for. */
export function Sorting({ workDate, items, auto }: { workDate: string; items: Sorted[]; auto: boolean }) {
  const [editing, setEditing] = useState<Sorted | null>(null);
  const sort = useFetcher<SortResult>();
  const flip = useFetcher<SortResult>();
  const action = `/day/${workDate}/sort`;
  const heading = useId();
  const jobs = [...new Set(items.flatMap(i => i.job ?? []))];
  const on = flip.formData ? flip.formData.get('on') === 'true' : auto;

  return (
    <section className="sorting" aria-labelledby={heading}>
      <Title order={3} size="h5" id={heading}>
        Activity so far
      </Title>
      <Text size="sm" c="dimmed">
        For today's timeline and nudges. This doesn't add hours.
      </Text>
      <ul className="lines">
        {items.map(i => (
          <li key={i.label}>
            <Group justify="space-between" wrap="nowrap" align="baseline">
              <span>
                {i.label}{' '}
                <Text span size="sm" c="dimmed">
                  {i.minutes} min
                </Text>
              </span>
              <Button variant="subtle" size="compact-sm" onClick={() => setEditing(i)}>
                {i.kind === null || i.kind === 'unsure' ? 'Choose' : 'Change'}
                <span className="sr-only"> {i.label}</span>
              </Button>
            </Group>
            <Text size="sm" component="div">
              <Kind item={i} />
            </Text>
          </li>
        ))}
      </ul>
      <Stack gap="sm" align="flex-start">
        {items.some(i => i.kind === null) && (
          <Button
            variant="default"
            loading={sort.state !== 'idle'}
            onClick={() => sort.submit({ intent: 'sort' }, { method: 'post', action })}
          >
            Sort into jobs
          </Button>
        )}
        {sort.data?.error && (
          <Alert color="red" role="alert">
            {sort.data.error}
          </Alert>
        )}
        <Switch
          className="switch"
          isSelected={on}
          onChange={next => void flip.submit({ intent: 'auto', on: String(next) }, { method: 'post', action })}
        >
          <i aria-hidden />
          Sort new activity automatically
        </Switch>
      </Stack>
      <Drawer
        opened={editing !== null}
        onClose={() => setEditing(null)}
        position="bottom"
        size="auto"
        title={editing && `What is “${editing.label}” for?`}
        closeButtonProps={{ 'aria-label': 'Close' }}
        classNames={{ content: 'sheet' }}
      >
        {editing && (
          <SortForm item={editing} jobs={jobs} workDate={workDate} action={action} onClose={() => setEditing(null)} />
        )}
      </Drawer>
    </section>
  );
}

function Kind({ item }: { item: Sorted }) {
  if (item.job) return <JobName job={item.job} />;
  if (item.kind === 'personal') return 'Not work';
  return item.kind === 'unsure' ? 'Not sure' : 'Not sorted yet';
}

function SortForm({
  item,
  jobs,
  workDate,
  action,
  onClose,
}: {
  item: Sorted;
  jobs: string[];
  workDate: string;
  action: string;
  onClose: () => void;
}) {
  const [job, setJob] = useState(item.job);
  const save = useFetcher<SortResult>();
  const busy = save.state !== 'idle';
  useEffect(() => {
    if (save.state === 'idle' && save.data?.error === null) onClose();
  }, [save.state, save.data, onClose]);
  const submit = (to: string) => save.submit({ intent: 'set', label: item.label, job: to }, { method: 'post', action });
  return (
    <Stack>
      <JobPicker value={job} dayJobs={jobs} workDate={workDate} onChange={setJob} />
      {save.data?.error && (
        <Alert color="red" role="alert">
          {save.data.error}
        </Alert>
      )}
      <Group>
        <Button disabled={!job} loading={busy} onClick={() => submit(job!)}>
          Save
        </Button>
        <Button variant="default" disabled={busy} onClick={() => submit('')}>
          Not work
        </Button>
      </Group>
    </Stack>
  );
}
