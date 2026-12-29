import { config } from '../../src/config.server.ts';
import { Evidence, publishDay, readDay } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { jotsOn, sortedOn } from '../../src/jots.ts';
import { stills } from '../../src/stills.server.ts';
import { isWorkDate } from '../../src/time.ts';
import { canSend, receive, refuse } from '../ingest.server.ts';
import type { Route } from './+types/api.ingest';

/** GET what a review needs before it sends a day: the notes still to sort, which ones are sorted, and the time already filled in. */
export function loader({ request, params }: Route.LoaderArgs) {
  if (!canSend(request)) return refuse(401, 'That token is not valid here.');
  if (!isWorkDate(params.date)) return refuse(404, 'The address must end in a date, YYYY-MM-DD.');
  const iso = (t: number) => new Date(t).toISOString();
  const filled = readDay(db, params.date)?.answers ?? [];
  return Response.json({
    unsorted: jotsOn(db, params.date).map(j => ({ ...j, at: iso(j.at) })),
    sorted: sortedOn(db, params.date),
    filled: filled.map(({ id: _, ...a }) => ({ ...a, start: iso(a.start), end: iso(a.end) })),
  });
}

/** PUT one day's evidence. The answer lists the gaps left and the stills each has, so the sender can add more. */
export const action = ({ request, params }: Route.ActionArgs) =>
  receive(request, params.date, Evidence, async evidence => {
    const mealsAnswer = publishDay(db, params.date, evidence, config.timezone);
    const now = Date.now();
    const marks = readDay(db, params.date)?.timeline?.marks.filter(m => m.kind === 'gap') ?? [];
    const gaps = await Promise.all(
      marks.map(async ({ start, end }) => ({ start, end, stills: await stills.between(start, end!, now) })),
    );
    return { url: `${config.publicBaseUrl}/day/${params.date}`, gaps, ...mealsAnswer };
  });
