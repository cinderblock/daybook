import { redirect, useSearchParams } from 'react-router';
import { z } from 'zod';

import { assistant } from '../../src/assistant.server.ts';
import { requireOwner } from '../../src/auth.server.ts';
import { calendars } from '../../src/calendars.server.ts';
import { readAccounts } from '../../src/calendars.ts';
import { captures } from '../../src/captures.server.ts';
import { config } from '../../src/config.server.ts';
import { AnswerForm, LineForm, answerGap, clearAnswer, editLine, sendChanges, sendDay } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { usualMeals } from '../../src/meals.ts';
import { Refused } from '../../src/refused.ts';
import { sortsByItself } from '../../src/sorting.ts';
import { isWorkDate } from '../../src/time.ts';
import { timesheet } from '../../src/timesheet.server.ts';
import { TimesheetError } from '../../src/timesheet/types.ts';
import { EVERYTHING, formatView, labelsOf, showsEither } from '../../src/views.ts';
import { usualWorkouts } from '../../src/workouts.ts';
import { Feed } from '../components/Feed.tsx';
import { loadDay } from '../day.server.ts';
import { keepView, readView } from '../view.server.ts';
import type { Route } from './+types/day';

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireOwner(request);
  const view = await readView(request);
  const shown = labelsOf(view);
  const url = new URL(request.url);
  if (url.searchParams.has('nudge')) {
    // What a nudge asks about has to be here. Only on arriving, so another view can be picked after.
    url.searchParams.delete('nudge');
    const headers = showsEither(shown) ? undefined : { 'Set-Cookie': await keepView(EVERYTHING) };
    throw redirect(url.pathname + url.search, { headers });
  }
  return {
    first: await loadDay(params.date, shown),
    /** The same for every day. */
    shared: {
      view: formatView(view),
      usual: shown.includes('food') ? usualMeals(db, Date.now()) : [],
      usualWorkouts: shown.includes('workouts') ? usualWorkouts(db, Date.now(), config.timezone) : [],
      timezone: config.timezone,
      hasAssistant: assistant !== null,
      autoSort: sortsByItself(db),
    },
    calendarProblem: showsEither(shown) && calendars !== null && readAccounts(db).some(a => a.problem),
    captureProblem: showsEither(shown) && (captures?.overdue(Date.now()) ?? false),
  };
}
export type Shared = Awaited<ReturnType<typeof loader>>['shared'];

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
        if ((await sendDay(db, timesheet, date)).length === 0) throw new Refused('Nothing here is waiting to be sent.');
        return { error: null };
      default:
        throw new Response('Unknown action', { status: 400 });
    }
    await sendChanges(db, timesheet, date);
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

// The address follows the scroll, so the title can't name one day.
export const meta: Route.MetaFunction = () => [{ title: 'Daybook' }];

export default function Days({ loaderData }: Route.ComponentProps) {
  // A nudge about an event opens it.
  const event = useSearchParams()[0].get('event');
  // Keyed, so going to a day that isn't loaded starts a new feed there.
  return <Feed key={`${loaderData.first.day.workDate} ${event}`} event={Number(event)} {...loaderData} />;
}
