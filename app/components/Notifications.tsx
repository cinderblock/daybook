import { Alert, Button, Group, Text, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useFetcher } from 'react-router';

import { type PushState, pushState, turnOff, turnOn } from '../push-client.ts';
import type { NowResult } from '../routes/now.tsx';

const WHY_NOT: Partial<Record<PushState, string>> = {
  denied: 'Notifications are blocked for Daybook. Allow them in Settings.',
  'needs-install': 'Add Daybook to your Home Screen and open it from there to get nudges.',
  unsupported: "This browser can't show notifications.",
};

export function Notifications({ publicKey }: { publicKey: string }) {
  const [state, setState] = useState<PushState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const server = useFetcher<NowResult>();

  useEffect(() => void pushState().then(setState), []);

  async function run(change: () => Promise<Record<string, string> | null>) {
    setError(null);
    try {
      const form = await change();
      if (form) await server.submit(form, { method: 'post' });
      setState(await pushState());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }

  const problem = error ?? server.data?.error;
  return (
    <section aria-label="Nudges" className="nudges">
      <Title order={2} size="h4">
        Nudges
      </Title>
      <Text size="sm" c="dimmed" mb="xs">
        A notification after 45 quiet minutes at work, when something you planned is up, and once a day from 10 AM while
        finished days have hours to send.
      </Text>
      {state && WHY_NOT[state] && <Text size="sm">{WHY_NOT[state]}</Text>}
      <Group gap="xs">
        {state === 'off' && (
          <Button
            variant="default"
            loading={server.state !== 'idle'}
            onClick={() => run(async () => ({ intent: 'subscribe', ...(await turnOn(publicKey)) }))}
          >
            Turn on nudges
          </Button>
        )}
        {state === 'on' && (
          <>
            <Button
              variant="default"
              loading={server.state !== 'idle'}
              onClick={() => run(async () => ({ intent: 'test' }))}
            >
              Send a test
            </Button>
            <Button
              variant="subtle"
              onClick={() =>
                run(async () => {
                  const endpoint = await turnOff();
                  return endpoint ? { intent: 'unsubscribe', endpoint } : null;
                })
              }
            >
              Turn off
            </Button>
          </>
        )}
      </Group>
      {problem && (
        <Alert color="red" mt="xs" role="alert">
          {problem}
        </Alert>
      )}
    </section>
  );
}
