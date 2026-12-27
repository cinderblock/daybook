import { z } from 'zod';

import { config } from '../../src/config.server.ts';
import { Evidence, publishDay, readDay } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { jotsOn } from '../../src/jots.ts';
import { stills } from '../../src/stills.server.ts';
import { isWorkDate } from '../../src/time.ts';
import { canSend, refuse } from '../ingest.server.ts';
import type { Route } from './+types/api.ingest';

/** GET what a review needs before it sends a day: the notes still to sort, and the time already filled in. */
export function loader({ request, params }: Route.LoaderArgs) {
  if (!canSend(request)) return refuse(401, 'That token is not valid here.');
  if (!isWorkDate(params.date)) return refuse(404, 'The address must end in a date, YYYY-MM-DD.');
  const iso = (t: number) => new Date(t).toISOString();
  const filled = readDay(db, params.date)?.answers ?? [];
  return Response.json({
    unsorted: jotsOn(db, params.date).map(j => ({ ...j, at: iso(j.at) })),
    filled: filled.map(({ id: _, ...a }) => ({ ...a, start: iso(a.start), end: iso(a.end) })),
  });
}

/** PUT one day's evidence. The answer lists the gaps left and the stills each has, so the sender can add more. */
export async function action({ request, params }: Route.ActionArgs) {
  if (!canSend(request)) return refuse(401, 'That token is not valid here.');
  if (request.method !== 'PUT') return refuse(405, 'Use PUT.');
  if (!isWorkDate(params.date)) return refuse(404, 'The address must end in a date, YYYY-MM-DD.');
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuse(400, 'The body is not JSON.');
  }
  const evidence = Evidence.safeParse(body);
  if (!evidence.success) return refuse(400, z.prettifyError(evidence.error));
  try {
    publishDay(db, params.date, evidence.data, config.timezone);
  } catch (error) {
    if (error instanceof RangeError) return refuse(400, error.message);
    throw error;
  }
  const now = Date.now();
  const marks = readDay(db, params.date)?.timeline?.marks.filter(m => m.kind === 'gap') ?? [];
  const gaps = await Promise.all(
    marks.map(async ({ start, end }) => ({ start, end, stills: await stills.between(start, end!, now) })),
  );
  return Response.json({ url: `${config.publicBaseUrl}/day/${params.date}`, gaps });
}
