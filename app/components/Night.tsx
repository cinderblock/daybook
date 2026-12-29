import { Alert, Button, Drawer, Group, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Button as AriaButton } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { Night as Data } from '../../src/sleep.ts';
import { MINUTE, formatDate, formatDuration, formatRange } from '../../src/time.ts';
import type { Result } from '../routes/day.tsx';
import { ClockField } from './fields.tsx';

/** A night is squeezed to fit, but a longer sleep still looks longer. */
const SLEEP_PX_PER_HOUR = 12;

/** What's between two days' timelines: the sleep, and the time left out. */
export function Night({
  workDate,
  night,
  showsSleep,
  timezone,
}: {
  workDate: string;
  night: Data;
  showsSleep: boolean;
  timezone: string;
}) {
  const [open, setOpen] = useState(false);
  const { sleep, measured, parts } = night;
  return (
    <>
      <ol className="night" aria-label="Night before">
        {parts.map(p => {
          const length = formatDuration(p.end - p.start);
          if (p.kind === 'skipped') {
            return (
              <li key={p.start} className="skipped">
                <span>{length} skipped</span>
              </li>
            );
          }
          return (
            <li
              key={p.start}
              className={sleep ? 'asleep' : 'asleep guess'}
              style={{ minHeight: ((p.end - p.start) / (60 * MINUTE)) * SLEEP_PX_PER_HOUR }}
            >
              <AriaButton className="pick" onPress={() => setOpen(true)}>
                <time>{formatRange(p.start, p.end, timezone)}</time>{' '}
                {sleep ? (
                  <>
                    <b>Slept {length}</b> <u>Change</u>
                    {measured?.detail && <small>{measured.detail}</small>}
                  </>
                ) : (
                  <>
                    <b>Quiet {length}</b> <u>Asleep?</u>
                  </>
                )}
              </AriaButton>
            </li>
          );
        })}
        {showsSleep && !parts.some(p => p.kind === 'sleep') && (
          <li>
            <AriaButton className="pick" onPress={() => setOpen(true)}>
              <u>Add sleep</u>
            </AriaButton>
          </li>
        )}
      </ol>
      <Drawer
        opened={open}
        onClose={() => setOpen(false)}
        position="bottom"
        size="auto"
        title={`Sleep before ${formatDate(workDate)} ${workDate}`}
        closeButtonProps={{ 'aria-label': 'Close' }}
        classNames={{ content: 'sheet' }}
      >
        <SleepForm workDate={workDate} night={night} onClose={() => setOpen(false)} />
      </Drawer>
    </>
  );
}

function SleepForm({ workDate, night, onClose }: { workDate: string; night: Data; onClose: () => void }) {
  const { saved, measured, guess, recent } = night;
  const [start, setStart] = useState(night.times.start);
  const [end, setEnd] = useState(night.times.end);
  const save = useFetcher<Result>();
  useEffect(() => {
    if (save.state === 'idle' && save.data?.error === null) onClose();
  }, [save.state, save.data, onClose]);
  const submit = (values: Record<string, string>) =>
    void save.submit(values, { method: 'post', action: `/day/${workDate}/sleep` });
  const busy = save.state !== 'idle';
  return (
    <Stack>
      {measured && !saved && <Text size="sm">Measured automatically. Adjust if needed.</Text>}
      {guess && <Text size="sm">Guessed from the overnight quiet stretch. Adjust if needed.</Text>}
      <Group>
        <ClockField label="Fell asleep" value={start} onChange={setStart} />
        <ClockField label="Woke up" value={end} onChange={setEnd} />
      </Group>
      {recent && (
        <Text size="sm" c="dimmed">
          7-day average: {formatDuration(recent.average)} ({recent.nights} {recent.nights === 1 ? 'night' : 'nights'})
        </Text>
      )}
      {save.data?.error && (
        <Alert color="red" role="alert">
          {save.data.error}
        </Alert>
      )}
      <Group>
        <Button loading={busy} disabled={!start || !end} onClick={() => submit({ intent: 'save', start, end })}>
          Save
        </Button>
        {saved && (
          <Button
            variant="subtle"
            color={measured ? undefined : 'red'}
            disabled={busy}
            onClick={() => submit({ intent: 'remove' })}
          >
            {measured ? 'Use measured times' : 'Remove'}
          </Button>
        )}
      </Group>
    </Stack>
  );
}
