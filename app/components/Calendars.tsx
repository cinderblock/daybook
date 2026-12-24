import { Alert, Button, Group, Text, Title } from '@mantine/core';
import { Switch } from 'react-aria-components';
import { Form, useFetcher } from 'react-router';

import type { AccountView } from '../../src/calendars.ts';
import type { NowResult } from '../routes/now.tsx';

/** How connecting an account went. */
export type Connected = 'yes' | 'declined' | 'failed';
const WENT_WRONG: Record<string, string> = {
  declined:
    'Nothing was connected. Daybook needs both permissions Google asks about: your list of calendars, and their events.',
  failed: "That didn't work, and nothing was connected. Try again.",
} satisfies Partial<Record<Connected, string>>;

export function Calendars({ accounts, connected }: { accounts: AccountView[]; connected: string | null }) {
  const wrong = connected && WENT_WRONG[connected];
  return (
    <section aria-label="Calendars" className="nudges">
      <Title order={2} size="h4">
        Calendars
      </Title>
      <Text size="sm" c="dimmed" mb="xs">
        Events help say what a gap was, and hold off nudges until they end. Daybook can't change your calendars.
      </Text>
      {wrong && (
        <Alert color="red" mb="xs" role="alert">
          {wrong}
        </Alert>
      )}
      {accounts.map(a => (
        <Account key={a.email} account={a} />
      ))}
      <Form method="post" action="/calendar/connect" reloadDocument>
        <Button type="submit" variant="default" mt="xs">
          {accounts.length ? 'Connect another Google account' : 'Connect a Google account'}
        </Button>
      </Form>
    </section>
  );
}

function Account({ account }: { account: AccountView }) {
  const leave = useFetcher<NowResult>();
  return (
    <div role="group" aria-label={account.email}>
      <Group justify="space-between" wrap="nowrap">
        <Text fw={600} truncate>
          {account.email}
        </Text>
        <Button
          variant="subtle"
          size="compact-sm"
          loading={leave.state !== 'idle'}
          onClick={() => leave.submit({ intent: 'disconnect', email: account.email }, { method: 'post' })}
        >
          Disconnect
          <span className="sr-only"> {account.email}</span>
        </Button>
      </Group>
      {(leave.data?.error ?? account.problem) && (
        <Alert color="red" my="xs" role="alert">
          {leave.data?.error ?? account.problem}
        </Alert>
      )}
      {account.calendars.map(c => (
        <CalendarSwitch key={c.id} calendar={c} />
      ))}
    </div>
  );
}

function CalendarSwitch({ calendar }: { calendar: AccountView['calendars'][number] }) {
  const flip = useFetcher<NowResult>();
  const on = flip.formData ? flip.formData.get('on') === 'true' : calendar.chosen;
  return (
    <>
      <Switch
        className="switch"
        isSelected={on}
        onChange={next =>
          void flip.submit({ intent: 'calendar', id: calendar.id, on: String(next) }, { method: 'post' })
        }
      >
        <i aria-hidden />
        {calendar.name}
      </Switch>
      {flip.data?.error && (
        <Alert color="red" role="alert">
          {flip.data.error}
        </Alert>
      )}
    </>
  );
}
