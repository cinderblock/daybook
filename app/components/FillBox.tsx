import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { useState } from 'react';
import { Label, Text as Hint, TextArea, TextField } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { Proposal } from '../../src/fill.ts';
import { formatRange } from '../../src/time.ts';
import type { FillResult } from '../routes/day.fill.ts';
import { JobName } from './JobPicker.tsx';

/** Say what happened in plain words, then add the blocks that came out right. */
export function FillBox({ workDate, timezone }: { workDate: string; timezone: string }) {
  const [words, setWords] = useState('');
  const ask = useFetcher<FillResult>();
  const action = `/day/${workDate}/fill`;
  const busy = ask.state !== 'idle';
  const proposal = ask.data?.proposal;

  return (
    <Stack className="fill" gap="sm" mb="lg">
      <TextField className="field" value={words} maxLength={2000} onChange={setWords}>
        <Label>Say what happened</Label>
        <TextArea rows={2} />
        <Hint slot="description" className="hint">
          Such as “lunch till 1:30, then fixed the printer”
        </Hint>
      </TextField>
      <Group>
        <Button
          disabled={!words.trim()}
          loading={busy}
          onClick={() => ask.submit({ intent: 'ask', words }, { method: 'post', action })}
        >
          Suggest blocks
        </Button>
      </Group>
      <div aria-live="polite">
        {!busy && ask.data?.error && (
          <Alert color="red" role="alert">
            {ask.data.error}
          </Alert>
        )}
        {!busy && proposal && (
          <>
            {proposal.question && (
              <Alert mb="sm" title={proposal.question}>
                Add that above and try again.
              </Alert>
            )}
            {proposal.blocks.length === 0 && !proposal.question && <Text>No blocks to add.</Text>}
            {proposal.blocks.length > 0 && (
              <Text size="sm" c="dimmed">
                Suggested, not saved yet
              </Text>
            )}
            <ul className="lines">
              {proposal.blocks.map(b => (
                <Block key={`${proposal.id}-${b.start}`} block={b} action={action} timezone={timezone} />
              ))}
            </ul>
          </>
        )}
      </div>
    </Stack>
  );
}

function Block({ block, action, timezone }: { block: Proposal['blocks'][number]; action: string; timezone: string }) {
  const { start, end, job, note, recorded } = block;
  const add = useFetcher<FillResult>();
  const added = add.data?.error === null;
  const when = formatRange(start, end, timezone);
  return (
    <li>
      <Group justify="space-between" wrap="nowrap">
        <div>
          <div>
            {when} {job ? <JobName job={job} /> : <b>Not work</b>}
          </div>
          {note && <Text size="sm">{note}</Text>}
        </div>
        <Button
          variant={added ? 'subtle' : 'default'}
          disabled={added}
          loading={add.state !== 'idle'}
          onClick={() => add.submit({ intent: 'add', start, end, job: job ?? '', note }, { method: 'post', action })}
        >
          {added ? 'Added' : 'Add'}
          <span className="sr-only"> {when}</span>
        </Button>
      </Group>
      {job && recorded > 0 && !added && (
        <Text size="sm" c="dimmed">
          A computer already recorded {recorded} min of this, so those hours may count twice.
        </Text>
      )}
      {add.data?.error && (
        <Text size="sm" c="red" role="alert">
          {add.data.error}
        </Text>
      )}
    </li>
  );
}
