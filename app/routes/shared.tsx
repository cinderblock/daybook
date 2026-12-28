import { Alert, Container, Group, Text, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';

import { config } from '../../src/config.server.ts';
import { db } from '../../src/db.server.ts';
import { type SharedDay, type SharedMeal, openShare, readShared } from '../../src/shares.ts';
import { formatDate, formatMonthDay } from '../../src/time.ts';
import { readCode } from '../share.server.ts';
import type { Route } from './+types/shared';

/** The one page of days that works without a sign-in: food and workouts, for whoever has a link. */
export async function loader({ request }: Route.LoaderArgs) {
  const now = Date.now();
  const code = await readCode(request);
  const share = code && openShare(db, code, now);
  if (!share) return { days: null, ends: null, over: code !== null };
  return {
    days: readShared(db, share, now, config.timezone),
    ends: formatMonthDay(share.expiresAt.getTime(), config.timezone),
    over: false,
  };
}

export const meta: Route.MetaFunction = () => [{ title: 'Food and workouts · Daybook' }];

const OVER = 'This link no longer works. Ask for a new one.';

export default function Shared({ loaderData: { days, ends, over } }: Route.ComponentProps) {
  const [opening, setOpening] = useState(!days);
  const [problem, setProblem] = useState<string | null>(null);
  // Also changes when another link is opened in the same tab, which doesn't load the page again.
  const { hash } = useLocation();

  useEffect(() => {
    // The code is after the #, so it isn't in the request for this page, or in a preview of the link.
    const code = hash.slice(1);
    if (!code) {
      if (!days)
        setProblem(over ? OVER : 'This link is incomplete. Open the full link you were sent, or ask for a new one.');
      return;
    }
    setOpening(true);
    setProblem(null);
    fetch('/shared/open', { method: 'POST', body: code })
      .then(answer => {
        if (answer.status === 404) return setProblem(OVER);
        if (!answer.ok) throw new Error(`Opening the link answered ${answer.status}`);
        // Loads the page with the cookie, and takes the code out of the address.
        window.location.replace('/shared');
      })
      .catch(error => {
        console.error(error);
        setProblem("The link couldn't be opened. Check your connection, then reload.");
      });
  }, [days, over, hash]);

  return (
    <Container size="xs" className="page">
      <Title order={1} size="h2">
        Food and workouts
      </Title>
      {problem ? (
        <Alert mt="md" role="alert">
          {problem}
        </Alert>
      ) : opening || !days ? (
        <Text mt="md">Opening…</Text>
      ) : (
        <>
          <Text size="sm" c="dimmed">
            The last 30 days. This link works until {ends}.
          </Text>
          {days.length === 0 && <Text mt="lg">No food or workouts in the last 30 days.</Text>}
          {days.map(d => (
            <Day key={d.date} day={d} />
          ))}
        </>
      )}
    </Container>
  );
}

const kcal = (n: number) => `${n.toLocaleString('en-US')} kcal`;

function Day({ day: { date, meals, workouts } }: { day: SharedDay }) {
  const known = meals.filter(m => m.calories !== null);
  return (
    <section className="shared-day" aria-label={date}>
      <Group justify="space-between" wrap="nowrap" align="baseline" mb="xs">
        <Title order={2} size="h4">
          {formatDate(date)}, {formatMonthDay(Date.parse(date), 'UTC')}
        </Title>
        {known.length > 0 && <b className="hours">{kcal(known.reduce((sum, m) => sum + m.calories!, 0))} eaten</b>}
      </Group>
      <ul className="lines workouts">
        {workouts.map((w, n) => (
          <li key={`workout-${n}`}>
            <Group justify="space-between" wrap="nowrap" align="baseline">
              <Text span c="dimmed">
                {w.time}
              </Text>
              <span className="hours">{w.length}</span>
            </Group>
            <div className="what">{w.what}</div>
          </li>
        ))}
        {meals.map((m, n) => (
          <Meal key={`meal-${n}`} meal={m} />
        ))}
      </ul>
    </section>
  );
}

function Meal({ meal: { time, name, items, calories } }: { meal: SharedMeal }) {
  const list = items.join(', ');
  return (
    <li>
      <Group justify="space-between" wrap="nowrap" align="baseline">
        <Text span c="dimmed">
          {time}
        </Text>
        <span className="hours">{calories === null ? 'No calories yet' : kcal(calories)}</span>
      </Group>
      <div>{name ?? (list || 'Meal')}</div>
      {name !== null && list && list !== name && (
        <Text size="sm" c="dimmed">
          {list}
        </Text>
      )}
    </li>
  );
}
