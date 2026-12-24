import { Alert, Anchor, Button, Container, Group, Stack, Text, Title } from '@mantine/core';
import { useState } from 'react';
import { Link, useFetcher, useSearchParams } from 'react-router';
import { z } from 'zod';

import { assistant } from '../../src/assistant.server.ts';
import { requireOwner } from '../../src/auth.server.ts';
import { calendars } from '../../src/calendars.server.ts';
import { readAccounts } from '../../src/calendars.ts';
import { config } from '../../src/config.server.ts';
import {
  AnswerForm,
  type DayView,
  LineForm,
  answerGap,
  clearAnswer,
  editLine,
  readDay,
  sendDay,
} from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { readMeals, usualMeals } from '../../src/meals.ts';
import { Refused } from '../../src/refused.ts';
import { readSorting, sortsByItself } from '../../src/sorting.ts';
import { stills } from '../../src/stills.server.ts';
import { clock24, formatDate, isWorkDate, workDateOf } from '../../src/time.ts';
import { timesheet } from '../../src/timesheet.server.ts';
import { TimesheetError } from '../../src/timesheet/types.ts';
import type { Mark } from '../../src/timeline.ts';
import { AnswerSheet, type Target } from '../components/AnswerSheet.tsx';
import { FillBox } from '../components/FillBox.tsx';
import { Food } from '../components/Food.tsx';
import { LineList } from '../components/LineList.tsx';
import { Sorting } from '../components/Sorting.tsx';
import { Timeline } from '../components/Timeline.tsx';
import type { Route } from './+types/day';

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireOwner(request);
  const day = isWorkDate(params.date) ? readDay(db, params.date) : null;
  if (!day) throw new Response('No such day', { status: 404 });
  const now = Date.now();
  const { timeline } = day;
  return {
    day,
    pictures: timeline ? await stills.between(timeline.start, timeline.end, now) : [],
    meals: readMeals(db, day.workDate, config.timezone),
    usual: usualMeals(db, now),
    /** Null on any day but today. */
    clock: workDateOf(now, config.timezone) === day.workDate ? clock24(now, config.timezone) : null,
    timezone: config.timezone,
    timesheetUrl: timesheet.dayUrl(day.workDate),
    calendarProblems: calendars ? readAccounts(db).filter(a => a.problem) : [],
    hasAssistant: assistant !== null,
    sorting: assistant && readSorting(db, day.workDate),
    autoSort: sortsByItself(db),
  };
}

export interface Result {
  error: string | null;
}

export async function action({ request, params }: Route.ActionArgs): Promise<Result> {
  await requireOwner(request);
  const { date } = params;
  if (!isWorkDate(date)) throw new Response('No such day', { status: 404 });
  const form = Object.fromEntries(await request.formData());
  try {
    switch (form.intent) {
      case 'answer':
        answerGap(db, date, AnswerForm.parse(form));
        break;
      case 'clear':
        clearAnswer(db, date, z.coerce.number().int().parse(form.start));
        break;
      case 'line':
        editLine(db, date, LineForm.parse(form));
        break;
      case 'send':
        await sendDay(db, timesheet, date);
        break;
      default:
        throw new Response('Unknown action', { status: 400 });
    }
    return { error: null };
  } catch (error) {
    if (error instanceof Refused) return { error: error.message };
    if (error instanceof z.ZodError) return { error: z.prettifyError(error) };
    if (error instanceof TimesheetError) {
      console.error(error);
      return { error: error.message };
    }
    throw error;
  }
}

export const meta = ({ params }: Route.MetaArgs) => [{ title: `${params.date} · Daybook` }];

export default function Day({ loaderData }: Route.ComponentProps) {
  // A nudge about an event opens it.
  const event = useSearchParams()[0].get('event');
  // Keyed, so nothing half-typed follows you to another day.
  return <DayPage key={`${loaderData.day.workDate} ${event}`} event={Number(event)} {...loaderData} />;
}

function targetOf(mark: Mark, answers: DayView['answers']): Target {
  const { start, end, kind, text, also = [], events = [] } = mark;
  return {
    start,
    end: end!,
    answer: (kind === 'answer' && answers.find(a => a.start === start)) || null,
    also,
    events: kind === 'event' ? [{ start, end: end!, title: text, private: mark.private! }] : events,
  };
}

function DayPage({
  event,
  day,
  calendarProblems,
  pictures,
  meals,
  usual,
  clock,
  timezone,
  timesheetUrl,
  hasAssistant,
  sorting,
  autoSort,
}: Route.ComponentProps['loaderData'] & { event: number }) {
  const [target, setTarget] = useState<Target | null>(() => {
    const mark = day.timeline?.marks.find(m => m.kind === 'event' && m.open && m.start === event);
    return mark ? targetOf(mark, day.answers) : null;
  });
  const send = useFetcher<Result>();
  const gaps = day.timeline?.marks.filter(m => m.kind === 'gap').length ?? 0;
  const total = day.lines.reduce((sum, l) => sum + l.hours, 0);
  const unsent = day.lines.filter(l => !l.sent).reduce((sum, l) => sum + l.hours, 0);

  return (
    <Container size="lg" className="page">
      <Group justify="space-between" wrap="nowrap" component="header">
        <div>
          <Title order={1} size="h2">
            {formatDate(day.workDate)}
          </Title>
          <Text c="dimmed">{day.workDate}</Text>
        </div>
        <Group component="nav" gap="xs" wrap="nowrap" aria-label="Days">
          <Button variant="default" component={Link} to="/now">
            Check in
          </Button>
          <DayLink date={day.previous} label="Earlier day" arrow="←" />
          <DayLink date={day.next} label="Later day" arrow="→" />
        </Group>
      </Group>
      <Text my="sm" fw={600}>
        {total} h{gaps > 0 && `, ${gaps} ${gaps === 1 ? 'gap' : 'gaps'} to fill`}
      </Text>
      {day.warnings.length > 0 && (
        <Alert color="yellow" mb="md" title="Some of this day couldn't be read">
          {day.warnings.map(w => (
            <div key={w}>{w}</div>
          ))}
        </Alert>
      )}
      {calendarProblems.length > 0 && (
        <Alert color="yellow" mb="md" title="Calendar events may be missing">
          {calendarProblems.map(a => (
            <div key={a.email}>
              {a.email}: {a.problem}
            </div>
          ))}
          <Anchor component={Link} to="/now" inherit>
            See your calendars
          </Anchor>
        </Alert>
      )}
      {hasAssistant && <FillBox workDate={day.workDate} timezone={timezone} />}
      <Food
        workDate={day.workDate}
        meals={meals}
        usual={usual}
        clock={clock}
        timezone={timezone}
        hasAssistant={hasAssistant}
      />
      <div className="columns">
        <section aria-label="Timeline">
          {day.timeline ? (
            <Timeline
              timeline={day.timeline}
              timezone={timezone}
              live={day.live}
              onPick={mark => setTarget(targetOf(mark, day.answers))}
            />
          ) : (
            <Text>Nothing was recorded this day.</Text>
          )}
        </section>
        <section aria-label="Hours">
          <LineList lines={day.lines} timesheetUrl={timesheetUrl} />
          <Stack gap="xs" mt="md" align="flex-start">
            {unsent > 0 && (
              <send.Form method="post">
                <Button type="submit" name="intent" value="send" size="md" loading={send.state !== 'idle'}>
                  Send {unsent} h to LibreHours
                </Button>
              </send.Form>
            )}
            {send.data?.error && (
              <Alert color="red" role="alert">
                {send.data.error}
              </Alert>
            )}
            <Text size="sm" c="dimmed">
              Hours arrive as drafts.{' '}
              <Anchor href={timesheetUrl} inherit>
                Submit them in LibreHours
              </Anchor>
            </Text>
          </Stack>
          {sorting && sorting.length > 0 && <Sorting workDate={day.workDate} items={sorting} auto={autoSort} />}
        </section>
      </div>
      <AnswerSheet
        target={target}
        pictures={pictures}
        dayJobs={day.lines.map(l => l.job)}
        workDate={day.workDate}
        timezone={timezone}
        onClose={() => setTarget(null)}
      />
    </Container>
  );
}

function DayLink({ date, label, arrow }: { date: string | null; label: string; arrow: string }) {
  if (!date) {
    return (
      <Button variant="default" disabled aria-label={label}>
        {arrow}
      </Button>
    );
  }
  return (
    <Button variant="default" component={Link} to={`/day/${date}`} aria-label={label}>
      {arrow}
    </Button>
  );
}
