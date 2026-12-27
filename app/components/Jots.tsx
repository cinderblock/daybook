import { Alert, Button, Drawer, Group, Stack, Text } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Label, Text as Hint, TextArea, TextField } from 'react-aria-components';
import { useFetcher } from 'react-router';

import { formatTime } from '../../src/time.ts';
import type { JotResult } from '../routes/day.jot.ts';
import { Suggestions } from './FillBox.tsx';

interface Props {
  workDate: string;
  timezone: string;
  hasAssistant: boolean;
}

/** The requests one jot can make. */
function useJot(workDate: string) {
  const fetcher = useFetcher<JotResult>();
  const send = (intent: JotResult['did'], id: string, words = '') =>
    void fetcher.submit({ intent, id, words }, { method: 'post', action: `/day/${workDate}/jot` });
  return { send, busy: fetcher.state !== 'idle', result: fetcher.data };
}

/** Write what happened, whatever jobs it was for. It's saved as it is, then sorted now or later. */
export function JotBox({ workDate, timezone, hasAssistant }: Props) {
  const [words, setWords] = useState('');
  /** Saving again under the same id changes what was saved. */
  const [id, setId] = useState<string>(() => crypto.randomUUID());
  const [savedId, setSavedId] = useState<string | null>(null);
  const [allAdded, setAllAdded] = useState(false);
  const save = useJot(workDate);
  const sort = useJot(workDate);
  const { result } = save;

  const startOver = () => {
    setWords('');
    setAllAdded(false);
    setId(crypto.randomUUID());
  };
  useEffect(() => {
    if (!result || result.error !== null) return;
    if (result.did === 'drop') setSavedId(null);
    if (result.did !== 'save') return;
    setSavedId(id);
    if (hasAssistant) sort.send('suggest', id);
    // Nothing more to do with these words here, so what's typed next is new.
    else startOver();
    // Once per answer.
  }, [result]);

  const asked = savedId && !sort.busy ? sort.result : null;
  return (
    <Stack className="fill" gap="sm">
      <TextField className="field" value={words} maxLength={2000} onChange={setWords}>
        <Label>What did you do?</Label>
        <TextArea rows={3} />
        <Hint slot="description" className="hint">
          It can cover several jobs, such as “30 min fixing the printer, and a couple of hours cleaning before that”
        </Hint>
      </TextField>
      <Group>
        <Button
          disabled={!words.trim() || allAdded}
          loading={save.busy || sort.busy}
          onClick={() => save.send('save', id, words)}
        >
          {!hasAssistant ? 'Save to sort later' : savedId ? 'Save and suggest again' : 'Save and suggest blocks'}
        </Button>
        {hasAssistant && savedId && (
          <Button
            variant="default"
            disabled={save.busy || sort.busy}
            onClick={() => {
              setSavedId(null);
              startOver();
            }}
          >
            Write something else
          </Button>
        )}
      </Group>
      <div aria-live="polite">
        {result?.error && (
          <Alert color="red" role="alert">
            {result.error}
          </Alert>
        )}
        {savedId && !result?.error && (
          <Alert color="green" mb="sm" role="status">
            <Group justify="space-between">
              <span>{allAdded ? 'Saved and sorted.' : "Saved. It stays on the timeline until it's sorted."}</span>
              {!hasAssistant && (
                <Button variant="default" size="xs" loading={save.busy} onClick={() => save.send('drop', savedId)}>
                  Undo
                </Button>
              )}
            </Group>
          </Alert>
        )}
        {asked?.error && (
          <Alert color="red" role="alert">
            {asked.error}
          </Alert>
        )}
        {asked?.proposal && (
          <Suggestions
            key={asked.proposal.id}
            proposal={asked.proposal}
            action={`/day/${workDate}/fill`}
            timezone={timezone}
            onAllAdded={() => {
              setAllAdded(true);
              save.send('sorted', id);
            }}
          >
            Add that above and save again.
          </Suggestions>
        )}
      </div>
    </Stack>
  );
}

export interface JotTarget {
  id: string;
  at: number;
  text: string;
}

interface SheetProps extends Props {
  onClose: () => void;
}

/** What was written, with ways to sort it. */
export function JotSheet({ jot, ...props }: SheetProps & { jot: JotTarget | null }) {
  return (
    <Drawer
      opened={jot !== null}
      onClose={props.onClose}
      position="bottom"
      size="auto"
      title={jot && `Written at ${formatTime(jot.at, props.timezone)}`}
      closeButtonProps={{ 'aria-label': 'Close' }}
      classNames={{ content: 'sheet' }}
    >
      {jot && <JotForm key={jot.id} jot={jot} {...props} />}
    </Drawer>
  );
}

function JotForm({ jot, workDate, timezone, hasAssistant, onClose }: SheetProps & { jot: JotTarget }) {
  const { send, busy, result } = useJot(workDate);
  useEffect(() => {
    if (result?.did === 'sorted' && result.error === null) onClose();
  }, [result, onClose]);
  return (
    <Stack>
      <Text style={{ whiteSpace: 'pre-wrap' }}>{jot.text}</Text>
      <Text size="sm" c="dimmed">
        Once its time is filled in, mark it as sorted. A review that sends this day can do both.
      </Text>
      {!busy && result?.error && (
        <Alert color="red" role="alert">
          {result.error}
        </Alert>
      )}
      {!busy && result?.proposal && (
        <Suggestions
          key={result.proposal.id}
          proposal={result.proposal}
          action={`/day/${workDate}/fill`}
          timezone={timezone}
          onAllAdded={() => send('sorted', jot.id)}
        >
          Fill it in by hand on the timeline.
        </Suggestions>
      )}
      <Group>
        {hasAssistant && (
          <Button loading={busy} onClick={() => send('suggest', jot.id)}>
            Suggest blocks
          </Button>
        )}
        <Button variant="default" disabled={busy} onClick={() => send('sorted', jot.id)}>
          Mark as sorted
        </Button>
      </Group>
    </Stack>
  );
}
