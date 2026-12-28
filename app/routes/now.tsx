import { Alert, Button, Container, Group, Stack, Text, Title } from '@mantine/core';
import { useEffect, useState } from 'react';
import { Input, Label, Radio, RadioGroup, SearchField } from 'react-aria-components';
import { Link, useFetcher, useRevalidator } from 'react-router';
import { z } from 'zod';

import { assistant } from '../../src/assistant.server.ts';
import { requireOwner } from '../../src/auth.server.ts';
import {
  type Recent,
  activePlan,
  checkIn,
  endPlan,
  likelyJobs,
  momentAt,
  quietNow,
  recentTime,
} from '../../src/checkin.ts';
import { calendars } from '../../src/calendars.server.ts';
import { readAccounts } from '../../src/calendars.ts';
import { config } from '../../src/config.server.ts';
import { clearAnswer } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { addBlock } from '../../src/fill.ts';
import { DeviceForm, addDevice, notify, removeDevice, vapidKeys, webPush } from '../../src/push.ts';
import { Refused } from '../../src/refused.ts';
import { ShareForm, createShare, readShares, removeShare } from '../../src/shares.ts';
import { MINUTE, formatRange, formatTime, workDateOf } from '../../src/time.ts';
import { Calendars } from '../components/Calendars.tsx';
import { JobName } from '../components/JobPicker.tsx';
import { JotBox } from '../components/Jots.tsx';
import { Notifications } from '../components/Notifications.tsx';
import { Shares } from '../components/Shares.tsx';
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
    recent: recentTime(moment, config.timezone),
    plan: plan && { job: plan.job, note: plan.note, end: plan.endAt.getTime() },
    jobs: likelyJobs(db, moment),
    publicKey: vapidKeys(db).publicKey,
    hasAssistant: assistant !== null,
    /** Null: this install can't read calendars. */
    accounts: calendars && readAccounts(db),
    shares: readShares(db, now),
    connected: new URL(request.url).searchParams.get('calendar'),
  };
}

const optionalMoment = z.string().transform(s => (s ? z.coerce.number().int().parse(s) : null));

const CheckInForm = z.object({
  /** The quiet stretch being filled. Empty: starting now. */
  since: optionalMoment,
  minutes: z.coerce
    .number()
    .int()
    .min(0)
    .max(12 * 60),
  /** Empty: not work. */
  job: z.string().max(300),
  note: z.string().trim().max(500),
});

const FinishedForm = CheckInForm.omit({ since: true }).extend({
  /** Empty: `minutes` before the end. */
  start: optionalMoment,
  /** Empty: now. */
  end: optionalMoment,
});

export interface NowResult {
  error: string | null;
  done?: { start: number; end: number; job: string | null };
  /** A new share link. This is the only time it's sent. */
  shared?: { id: string; url: string };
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
      case 'just-finished': {
        const { start, minutes, job, note, ...times } = FinishedForm.parse(form);
        const end = times.end ?? now;
        if (end > now) throw new Refused('That ends in the future.');
        const done = { start: start ?? end - minutes * MINUTE, end, job: job || null };
        addBlock(db, workDateOf(done.start, config.timezone), { ...done, note }, now, config.timezone);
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
      case 'share': {
        const { id, code } = createShare(db, ShareForm.parse(form), now);
        // In the fragment, so the code never reaches a server or proxy log.
        return { error: null, shared: { id, url: `${config.publicBaseUrl}/shared#${code}` } };
      }
      case 'unshare':
        removeShare(db, z.string().parse(form.id));
        return { error: null };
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
  const { today, timezone, since, recent, plan, jobs, publicKey, hasAssistant, accounts, shares, connected } =
    loaderData;
  const save = useFetcher<NowResult>();
  const [finished, setFinished] = useState(false);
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
        <Chips
          label="When"
          value={finished ? 'finished' : 'now'}
          options={[
            { value: 'finished', label: 'Just finished' },
            { value: 'now', label: since ? `Since ${formatTime(since, timezone)}` : 'Starting now' },
          ]}
          onChange={v => setFinished(v === 'finished')}
        />
        {finished && <JotBox workDate={today} timezone={timezone} hasAssistant={hasAssistant} />}
        {finished && recent && (
          <Title order={2} size="h4" mt="md">
            Or add one job at a time
          </Title>
        )}
        {/* Fresh after each answer, so nothing typed for one goes into the next. */}
        {finished && recent && (
          <FinishedPanel
            key={`finished-${recent.end}-${done?.start}`}
            recent={recent}
            timezone={timezone}
            jobs={jobs}
            today={today}
            busy={save.state !== 'idle'}
            onSave={values => save.submit({ intent: 'just-finished', ...values }, { method: 'post' })}
          />
        )}
        {!finished && (
          <CheckInPanel
            key={`${since}-${done?.start}`}
            since={since}
            jobs={jobs}
            today={today}
            busy={save.state !== 'idle'}
            onSave={values => save.submit({ intent: 'check-in', since: since ?? '', ...values }, { method: 'post' })}
          />
        )}
        <Notifications publicKey={publicKey} />
        {accounts && <Calendars accounts={accounts} connected={connected} />}
        <Shares shares={shares} timezone={timezone} />
      </Stack>
    </Container>
  );
}

interface ChipsProps {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
}

function Chips({ label, value, options, onChange }: ChipsProps) {
  return (
    <RadioGroup className="field" value={value} onChange={onChange} orientation="horizontal">
      <Label>{label}</Label>
      <div className="chips">
        {options.map(o => (
          <Radio key={o.value} value={o.value} className="chip">
            {o.label}
          </Radio>
        ))}
      </div>
    </RadioGroup>
  );
}

interface What {
  job: string;
  note: string;
}

interface FormProps<T> {
  jobs: string[];
  today: string;
  busy: boolean;
  onSave: (values: What & T) => void;
}

type FinishedProps = FormProps<{ start: number | ''; end: number | ''; minutes: number }> & {
  recent: Recent;
  timezone: string;
};

/** Say what already happened, the latest first: each one saved moves the end back to where it began. */
function FinishedPanel({ recent, timezone, onSave, ...rest }: FinishedProps) {
  const { end, lengths, since } = recent;
  const options = [
    ...lengths.map(m => ({
      value: `${m}`,
      label: m < 60 ? `${m} min` : `${m / 60} h`,
      start: '' as const,
      minutes: m,
    })),
    ...since.map(({ at, place }) => ({
      value: `since-${at}`,
      label: `From ${formatTime(at, timezone)}${place ? ` (${place})` : ''}`,
      start: at,
      minutes: 0,
    })),
  ];
  const [value, setValue] = useState(lengths.includes(60) ? '60' : '');
  // Also when the one that was picked is no longer offered.
  const chosen = options.find(o => o.value === value) ?? options[0]!;
  return (
    <>
      <Chips
        label={`Ending ${end ? `at ${formatTime(end, timezone)}` : 'now'}`}
        value={chosen.value}
        options={options}
        onChange={setValue}
      />
      <WhatPanel
        {...rest}
        onSave={what => onSave({ ...what, start: chosen.start, end: end ?? '', minutes: chosen.minutes })}
      />
    </>
  );
}

function CheckInPanel({ since, onSave, ...rest }: FormProps<{ minutes: number }> & { since: number | null }) {
  const [minutes, setMinutes] = useState(since ? 0 : 60);
  const ahead = since ? [{ minutes: 0, label: 'Now' }, ...AHEAD] : AHEAD;
  return (
    <>
      <Chips
        label={since ? 'Until' : 'For the next'}
        value={String(minutes)}
        options={ahead.map(a => ({
          value: String(a.minutes),
          label: a.minutes && since ? `+${a.label}` : a.label,
        }))}
        onChange={v => setMinutes(Number(v))}
      />
      <WhatPanel {...rest} onSave={what => onSave({ ...what, minutes })} />
    </>
  );
}

function WhatPanel({ jobs, today, busy, onSave }: FormProps<object>) {
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const all = useFetcher<typeof jobsLoader>();
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = words.length
    ? (all.data?.jobs ?? []).filter(j => words.every(w => j.toLowerCase().includes(w))).slice(0, 8)
    : jobs;

  return (
    <>
      <NoteField value={note} max={500} rows={1} onChange={setNote} />
      <div className="field" role="group" aria-label="What is it?">
        <span>Tap what it is to save</span>
        <div className="answers">
          {shown.map(j => (
            <Button key={j} variant="default" size="lg" disabled={busy} onClick={() => onSave({ job: j, note })}>
              <span className="job">
                <JobName job={j} />
              </span>
            </Button>
          ))}
          <Button variant="default" size="lg" disabled={busy} onClick={() => onSave({ job: '', note })}>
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
