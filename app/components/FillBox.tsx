import { Alert, Button, Group, Stack, Text } from '@mantine/core';
import { type ReactNode, useEffect, useState } from 'react';
import { Label, Text as Hint, TextArea, TextField } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { Proposal } from '../../src/fill.ts';
import { formatRange } from '../../src/time.ts';
import type { FillResult } from '../suggest.server.ts';
import { JobName } from './JobPicker.tsx';

/** Say what happened in plain words, then add the blocks that came out right. */
export function FillBox({ workDate, timezone, example }: { workDate: string; timezone: string; example: string }) {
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
          Such as “{example}”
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
          <Suggestions key={proposal.id} proposal={proposal} action={action} timezone={timezone}>
            Add that above and try again.
          </Suggestions>
        )}
      </div>
    </Stack>
  );
}

interface SuggestionsProps {
  proposal: Proposal;
  /** Where a block is added. */
  action: string;
  timezone: string;
  /** Every block has been added, and nothing is left to ask. */
  onAllAdded?: () => void;
  /** What to do about a question. */
  children: ReactNode;
}

/** Blocks to add one by one. Give it the proposal's id as its key. */
export function Suggestions({ proposal, action, timezone, onAllAdded, children }: SuggestionsProps) {
  const { blocks, question } = proposal;
  const [added, setAdded] = useState(0);
  const complete = added > 0 && added === blocks.length && !question;
  useEffect(() => {
    if (complete) onAllAdded?.();
    // Once, when the last one is in.
  }, [complete]);
  return (
    <>
      {question && (
        <Alert mb="sm" title={question}>
          {children}
        </Alert>
      )}
      {blocks.length === 0 && !question && <Text>No blocks to add.</Text>}
      {blocks.length > 0 && (
        <Text size="sm" c="dimmed">
          Suggested, not added yet
        </Text>
      )}
      <ul className="lines">
        {blocks.map(b => (
          <Block key={b.start} block={b} action={action} timezone={timezone} onAdded={() => setAdded(n => n + 1)} />
        ))}
      </ul>
    </>
  );
}

interface BlockProps {
  block: Proposal['blocks'][number];
  action: string;
  timezone: string;
  onAdded: () => void;
}

function Block({ block, action, timezone, onAdded }: BlockProps) {
  const { start, end, job, note, recorded } = block;
  const add = useFetcher<FillResult>();
  const added = add.data?.error === null;
  useEffect(() => {
    if (added) onAdded();
    // Once: it can't be added again.
  }, [added]);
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
