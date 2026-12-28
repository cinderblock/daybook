import { Alert, Button, Group, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { Text as AriaText, Input, Label, Switch, TextField } from 'react-aria-components';
import { useFetcher } from 'react-router';

import type { ShareView } from '../../src/shares.ts';
import { formatMonthDay, formatTime } from '../../src/time.ts';
import type { NowResult } from '../routes/now.tsx';

/** Links that show someone else food and workouts. */
export function Shares({ shares, timezone }: { shares: ShareView[]; timezone: string }) {
  const make = useFetcher<NowResult>();
  const [adding, setAdding] = useState(false);
  // Gone once it's turned off again.
  const made = shares.find(s => s.id === make.data?.shared?.id);

  return (
    <section aria-label="Share links" className="nudges">
      <Title order={2} size="h4">
        Share links
      </Title>
      <Text size="sm" c="dimmed" mb="xs">
        A link always shows the last 30 days of your food and workouts, and nothing else. Anyone who has it can look
        without signing in, but can't change anything. It works for 90 days, or until you turn it off.
      </Text>
      {shares.length > 0 && (
        <ul className="lines">
          {shares.map(s => (
            <ShareRow key={s.id} share={s} timezone={timezone} />
          ))}
        </ul>
      )}
      {make.data?.error && (
        <Alert color="red" my="xs" role="alert">
          {make.data.error}
        </Alert>
      )}
      {adding ? (
        <NewShare
          busy={make.state !== 'idle'}
          onCancel={() => setAdding(false)}
          onMake={async values => {
            await make.submit({ intent: 'share', ...values }, { method: 'post' });
            setAdding(false);
          }}
        />
      ) : (
        <>
          {made && <Made key={made.id} name={made.name} url={make.data!.shared!.url} />}
          <Button variant="default" mt="xs" onClick={() => setAdding(true)}>
            New share link
          </Button>
        </>
      )}
    </section>
  );
}

interface NewShareProps {
  busy: boolean;
  onMake: (values: { name: string; restaurants: string }) => void;
  onCancel: () => void;
}

function NewShare({ busy, onMake, onCancel }: NewShareProps) {
  const [name, setName] = useState('');
  const [restaurants, setRestaurants] = useState(false);
  return (
    <form
      className="new-share"
      onSubmit={e => {
        e.preventDefault();
        onMake({ name, restaurants: String(restaurants) });
      }}
    >
      <Stack gap="xs">
        <TextField className="field" value={name} maxLength={100} onChange={setName} autoFocus>
          <Label>Who is it for?</Label>
          <Input />
          <AriaText slot="description" className="hint">
            Only you see this.
          </AriaText>
        </TextField>
        <div>
          <Switch className="switch" isSelected={restaurants} onChange={setRestaurants}>
            <i aria-hidden />
            Show restaurant names
          </Switch>
          <Text size="sm" c="dimmed">
            They can say where you were. When off, a meal from a receipt shows its items, or just “Meal”. Words you
            typed yourself can still show.
          </Text>
        </div>
        <Group gap="xs">
          <Button type="submit" loading={busy} disabled={!name.trim()}>
            Make link
          </Button>
          <Button variant="subtle" onClick={onCancel}>
            Cancel
          </Button>
        </Group>
      </Stack>
    </form>
  );
}

function Made({ name, url }: { name: string; url: string }) {
  const [copied, setCopied] = useState<'yes' | 'no' | null>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied('yes');
    } catch (error) {
      console.error(error);
      setCopied('no');
    }
  }
  return (
    <Alert color="green" my="xs" title={`Copy the link for ${name} now. It's shown only once.`}>
      <Text size="sm" className="link">
        {url}
      </Text>
      <Group gap="xs" mt="xs">
        <Button variant="default" size="xs" onClick={copy}>
          Copy link
        </Button>
        <Text size="sm" role="status">
          {copied === 'yes' && 'Copied'}
          {copied === 'no' && "That didn't work. Select the link to copy it."}
        </Text>
      </Group>
    </Alert>
  );
}

function ShareRow({ share, timezone }: { share: ShareView; timezone: string }) {
  const end = useFetcher<NowResult>();
  const [asking, setAsking] = useState(false);
  const { id, name, restaurants, expires, opened } = share;
  return (
    <li>
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600} truncate>
          {name}
        </Text>
        {!asking && (
          <Button variant="subtle" size="compact-sm" onClick={() => setAsking(true)}>
            Turn off
            <span className="sr-only"> {name}</span>
          </Button>
        )}
      </Group>
      <Text size="sm" c="dimmed">
        {opened
          ? `Last opened ${formatMonthDay(opened, timezone)}, ${formatTime(opened, timezone)}.`
          : 'Not opened yet.'}{' '}
        Works until {formatMonthDay(expires, timezone)}.{restaurants && ' Shows restaurant names.'}
      </Text>
      {asking && (
        <Group gap="xs" mt="xs" role="group" aria-label={`Turn off ${name}?`}>
          <Text size="sm">Turn this link off for good?</Text>
          <Button
            color="red"
            size="xs"
            loading={end.state !== 'idle'}
            onClick={() => end.submit({ intent: 'unshare', id }, { method: 'post' })}
          >
            Turn off
          </Button>
          <Button variant="default" size="xs" autoFocus onClick={() => setAsking(false)}>
            Cancel
          </Button>
        </Group>
      )}
    </li>
  );
}
