import { Alert, Button, Container, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Input, Label, Radio, RadioGroup, SearchField } from 'react-aria-components';
import { Link, useFetcher, useRevalidator } from 'react-router';
import { z } from 'zod';

import { assistant } from '../../src/assistant.server.ts';
import { requireOwner } from '../../src/auth.server.ts';
import { activePlan, checkIn, endPlan, likelyJobs, momentAt, quietNow } from '../../src/checkin.ts';
import { calendars } from '../../src/calendars.server.ts';
import { readAccounts } from '../../src/calendars.ts';
import { config } from '../../src/config.server.ts';
import { clearAnswer } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { DeviceForm, addDevice, notify, removeDevice, vapidKeys, webPush } from '../../src/push.ts';
import { Refused } from '../../src/refused.ts';
import { MINUTE, formatRange, formatTime, workDateOf } from '../../src/time.ts';
import { Calendars } from '../components/Calendars.tsx';
import { JobName } from '../components/JobPicker.tsx';
import { FillBox } from '../components/FillBox.tsx';
import { Notifications } from '../components/Notifications.tsx';
import { NoteField } from '../components/fields.tsx';
import type { loader as jobsLoader } from './day.jobs.ts';
import type { Route } from './+types/now';

export async function loader({ request }: Route.LoaderArgs) {
  await requireOwner(request);
  const now = Date.now();
  const plan = activePlan(db, now);
  const moment = momentAt(db, now, config.timezone);
  return {
    today: workDateOf(now, config.timezone),
    timezone: config.timezone,
    since: quietNow(moment),
    plan: plan && { job: plan.job, note: plan.note, end: plan.endAt.getTime() },
    jobs: likelyJobs(db, moment),
    publicKey: vapidKeys(db).publicKey,
    hasAssistant: assistant !== null,
    /** Null: this install can't read calendars. */
    accounts: calendars && readAccounts(db),
    connected: new URL(request.url).searchParams.get('calendar'),
  };
}

const CheckInForm = z.object({
  /** The quiet stretch being filled. Empty: starting now. */
  since: z.string().transform(s => (s ? z.coerce.number().int().parse(s) : null)),
  minutes: z.coerce
    .number()
    .int()
    .min(0)
    .max(12 * 60),
  /** Empty: not work. */
  job: z.string().max(300),
  note: z.string().trim().max(500),
});

export interface NowResult {
  error: string | null;
  done?: { start: number; end: number; job: string | null };
}

export async function action({ request }: Route.ActionArgs): Promise<NowResult> {
  await requireOwner(request);
  const form = Object.fromEntries(await request.formData());
  const now = Date.now();
  try {
    switch (form.intent) {
      case 'check-in': {
        const { since, minutes, job, note } = CheckInForm.parse(form);
        const done = { start: since ?? now, end: now + minutes * MINUTE, job: job || null };
        checkIn(db, { ...done, note }, now, config.timezone);
        return { error: null, done };
      }
      case 'undo': {
        const start = z.coerce.number().int().parse(form.start);
        clearAnswer(db, workDateOf(start, config.timezone), start);
        return { error: null };
      }
      case 'end-plan':
        endPlan(db, now);
        return { error: null };
      case 'subscribe':
        addDevice(db, DeviceForm.parse(form));
        return { error: null };
      case 'unsubscribe':
        removeDevice(db, z.string().parse(form.endpoint));
        return { error: null };
      case 'calendar': {
        if (!calendars) throw new Response('Not here', { status: 404 });
        await calendars.choose(z.coerce.number().int().parse(form.id), form.on === 'true', now);
        return { error: null };
      }
      case 'all-calendars': {
        if (!calendars) throw new Response('Not here', { status: 404 });
        await calendars.chooseAll(z.string().parse(form.email), form.on === 'true', now);
        return { error: null };
      }
      case 'disconnect': {
        if (!calendars) throw new Response('Not here', { status: 404 });
        await calendars.disconnect(z.string().parse(form.email));
        return { error: null };
      }
      case 'test': {
        const message = { title: 'Nudges are on', body: 'Tap to check in.', url: '/now' };
        const { sent, errors } = await notify(db, webPush(db, config.publicBaseUrl), message);
        for (const e of errors) console.error(`A test notification wasn't delivered: ${e}`);
        if (errors[0]) return { error: `It couldn't be delivered: ${errors[0]}` };
        return { error: sent ? null : 'No device is signed up. Turn nudges off and on again.' };
      }
      default:
        throw new Response('Unknown action', { status: 400 });
    }
  } catch (error) {
    if (error instanceof Refused) return { error: error.message };
    if (error instanceof z.ZodError) return { error: z.prettifyError(error) };
    throw error;
  }
}

export const meta: Route.MetaFunction = () => [{ title: 'Check in · Daybook' }];

const AHEAD = [
  { minutes: 30, label: '30 min' },
  { minutes: 60, label: '1 h' },
  { minutes: 120, label: '2 h' },
  { minutes: 240, label: '4 h' },
];

export default function Now({ loaderData }: Route.ComponentProps) {
  const { today, timezone, since, plan, jobs, publicKey, hasAssistant, accounts, connected } = loaderData;
  const save = useFetcher<NowResult>();
  const { revalidate } = useRevalidator();
  const done = save.data?.done;

  useEffect(() => {
    // An installed app comes back hours later showing what it showed then.
    const refresh = () => document.visibilityState === 'visible' && void revalidate();
    document.addEventListener('visibilitychange', refresh);
    return () => document.removeEventListener('visibilitychange', refresh);
  }, [revalidate]);

  return (
    <Container size="xs" className="page">
      <Group justify="space-between" wrap="nowrap" component="header" mb="md">
        <Title order={1} size="h2">
          {since ? `Quiet since ${formatTime(since, timezone)}` : 'Check in'}
        </Title>
        <Button variant="default" component={Link} to={`/day/${today}`}>
          Today
        </Button>
      </Group>
      <Stack>
        {done && (
          <Alert color="green" role="status">
            <Group justify="space-between">
              <span>
                {formatRange(done.start, done.end, timezone)}: {done.job ? <JobName job={done.job} /> : 'Not work'}
              </span>
              <Button
                variant="default"
                size="xs"
                onClick={() => save.submit({ intent: 'undo', start: done.start }, { method: 'post' })}
              >
                Undo
              </Button>
            </Group>
          </Alert>
        )}
        {save.data?.error && (
          <Alert color="red" role="alert">
            {save.data.error}
          </Alert>
        )}
        {plan && !done && (
          <Alert title={`Until ${formatTime(plan.end, timezone)}`}>
            <Group justify="space-between">
              <span>{plan.note || (plan.job ? <JobName job={plan.job} /> : 'Not work')}</span>
              <Button
                variant="default"
                size="xs"
                onClick={() => save.submit({ intent: 'end-plan' }, { method: 'post' })}
              >
                Done now
              </Button>
            </Group>
          </Alert>
        )}
        <CheckInPanel
          // Fresh after each answer, so nothing typed for one goes into the next.
          key={`${since}-${done?.start}`}
          since={since}
          jobs={jobs}
          today={today}
          busy={save.state !== 'idle'}
          onSave={values => save.submit({ intent: 'check-in', since: since ?? '', ...values }, { method: 'post' })}
        />
        {hasAssistant && <FillBox workDate={today} timezone={timezone} />}
        <Notifications publicKey={publicKey} />
        {accounts && <Calendars accounts={accounts} connected={connected} />}
      </Stack>
    </Container>
  );
}

interface FormProps {
  since: number | null;
  jobs: string[];
  today: string;
  busy: boolean;
  onSave: (values: { minutes: number; job: string; note: string }) => void;
}

function CheckInPanel({ since, jobs, today, busy, onSave }: FormProps) {
  const [minutes, setMinutes] = useState(since ? 0 : 60);
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const all = useFetcher<typeof jobsLoader>();
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length
    ? (all.data?.jobs ?? []).filter(j => words.every(w => j.toLowerCase().includes(w))).slice(0, 8)
    : jobs;
  const ahead = since ? [{ minutes: 0, label: 'Now' }, ...AHEAD] : AHEAD;

  return (
    <>
      <RadioGroup
        className="field"
        value={String(minutes)}
        onChange={v => setMinutes(Number(v))}
        orientation="horizontal"
      >
        <Label>{since ? 'Until' : 'For the next'}</Label>
        <div className="chips">
          {ahead.map(a => (
            <Radio key={a.minutes} value={String(a.minutes)} className="chip">
              {a.minutes && since ? `+${a.label}` : a.label}
            </Radio>
          ))}
        </div>
      </RadioGroup>
      <NoteField value={note} max={500} rows={1} onChange={setNote} />
      <div className="field" role="group" aria-label="What is it?">
        <span>Tap what it is to save</span>
        <div className="answers">
          {shown.map(j => (
            <Button
              key={j}
              variant="default"
              size="lg"
              disabled={busy}
              onClick={() => onSave({ minutes, job: j, note })}
            >
              <span className="job">
                <JobName job={j} />
              </span>
            </Button>
          ))}
          <Button variant="default" size="lg" disabled={busy} onClick={() => onSave({ minutes, job: '', note })}>
            Not work
          </Button>
        </div>
      </div>
      {words.length > 0 && all.data && !all.data.error && shown.length === 0 && <Text size="sm">No job matches.</Text>}
      {all.data?.error && <Alert color="red">{all.data.error}</Alert>}
      <SearchField
        className="field"
        value={search}
        onChange={setSearch}
        onFocus={() => all.data || void all.load(`/day/${today}/jobs`)}
      >
        <Label>Find another job</Label>
        <Input />
      </SearchField>
    </>
  );
}
