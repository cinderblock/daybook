import { Alert, Anchor, Button, Drawer, Group, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useFetcher } from 'react-router';

import type { LineView } from '../../src/days.ts';
import type { Result } from '../routes/day.tsx';
import { JobName } from './JobPicker.tsx';
import { HoursField, NoteField } from './fields.tsx';

export function LineList({
  workDate,
  lines,
  timesheetUrl,
}: {
  workDate: string;
  lines: LineView[];
  timesheetUrl: string;
}) {
  const [editing, setEditing] = useState<LineView | null>(null);
  if (lines.length === 0) return <Text>No hours yet.</Text>;
  return (
    <>
      <ul className="lines">
        {lines.map(l => (
          <li key={l.id}>
            <Group justify="space-between" wrap="nowrap" align="baseline">
              <span>
                <JobName job={l.job} />
              </span>
              <b className="hours">{l.hours} h</b>
            </Group>
            {l.note && <Text size="sm">{l.note}</Text>}
            {l.problem && (
              <Text size="sm" c="red">
                {l.added ? 'Change not sent.' : 'Not sent.'} {l.problem}
              </Text>
            )}
            <Group gap="xs">
              {l.sent && (
                <Anchor size="sm" href={timesheetUrl}>
                  In LibreHours
                </Anchor>
              )}
              <Button variant="subtle" size="compact-sm" ml={l.sent ? 0 : -8} onClick={() => setEditing(l)}>
                Edit<span className="sr-only"> {l.job}</span>
              </Button>
            </Group>
          </li>
        ))}
      </ul>
      <Drawer
        opened={editing !== null}
        onClose={() => setEditing(null)}
        position="bottom"
        size="auto"
        title={editing && <JobName job={editing.job} />}
        closeButtonProps={{ 'aria-label': 'Close' }}
        classNames={{ content: 'sheet' }}
      >
        {editing && <LineForm key={editing.id} workDate={workDate} line={editing} onClose={() => setEditing(null)} />}
      </Drawer>
    </>
  );
}

function LineForm({ workDate, line, onClose }: { workDate: string; line: LineView; onClose: () => void }) {
  const [hours, setHours] = useState(line.hours);
  const [note, setNote] = useState(line.note);
  const save = useFetcher<Result>();
  useEffect(() => {
    if (save.state === 'idle' && save.data?.error === null) onClose();
  }, [save.state, save.data, onClose]);
  return (
    <Stack>
      <HoursField value={hours} min={0} onChange={setHours} />
      <NoteField value={note} max={1000} onChange={setNote} />
      {save.data?.error && (
        <Alert color="red" role="alert">
          {save.data.error}
        </Alert>
      )}
      <Group>
        <Button
          loading={save.state !== 'idle'}
          onClick={() =>
            save.submit({ intent: 'line', id: line.id, hours, note }, { method: 'post', action: `/day/${workDate}` })
          }
        >
          {hours === 0 ? 'Leave this off' : 'Save'}
        </Button>
      </Group>
    </Stack>
  );
}
