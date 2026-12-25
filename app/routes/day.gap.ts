import { requireOwner } from '../../src/auth.server.ts';
import { nearestGap } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { isWorkDate } from '../../src/time.ts';
import type { Route } from './+types/day.gap';

/** The nearest day before or after this one that still has a gap. */
export async function loader({ request, params }: Route.LoaderArgs) {
  await requireOwner(request);
  if (!isWorkDate(params.date)) throw new Response('No such day', { status: 404 });
  const toward: 'earlier' | 'later' = new URL(request.url).searchParams.get('toward') === 'later' ? 'later' : 'earlier';
  return { toward, date: nearestGap(db, params.date, toward) };
}

/** A jump happens when it's asked for. Asking again after a gap is filled would jump to the next one unasked. */
export const shouldRevalidate = () => false;
