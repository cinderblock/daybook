import { requireOwner } from '../../src/auth.server.ts';
import { isWorkDate } from '../../src/time.ts';
import { timesheet } from '../../src/timesheet.server.ts';
import { TimesheetError } from '../../src/timesheet/types.ts';
import type { Route } from './+types/day.jobs';

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireOwner(request);
  if (!isWorkDate(params.date)) throw new Response('Not a date', { status: 404 });
  try {
    return { jobs: (await timesheet.jobs(params.date)).map(j => j.fullName), error: null };
  } catch (error) {
    if (!(error instanceof TimesheetError)) throw error;
    console.error(error);
    return { jobs: [], error: error.message };
  }
}
