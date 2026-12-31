import { config } from '../../src/config.server.ts';
import { readDay, sendDay } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { isWorkDate } from '../../src/time.ts';
import { timesheet } from '../../src/timesheet.server.ts';
import { TimesheetError } from '../../src/timesheet/types.ts';
import { canSend, refuse } from '../ingest.server.ts';
import type { Route } from './+types/api.ingest.send';

/** POST to send a finished day to LibreHours as drafts: what isn't there yet, and what changed since. The answer lists those lines. */
export async function action({ request, params }: Route.ActionArgs) {
  if (!canSend(request)) return refuse(401, 'That token is not valid here.');
  if (request.method !== 'POST') return refuse(405, 'Use POST.');
  const day = isWorkDate(params.date) ? readDay(db, params.date) : null;
  if (!day) return refuse(404, 'There is no such day. The address must have a date in it, YYYY-MM-DD.');
  if (day.live) return refuse(409, "That day is still under way. Send it once it's reviewed.");
  try {
    const lines = await sendDay(db, timesheet, params.date);
    return Response.json({ url: `${config.publicBaseUrl}/day/${params.date}`, lines });
  } catch (error) {
    if (!(error instanceof TimesheetError)) throw error;
    console.error(error);
    return refuse(502, error.message);
  }
}
