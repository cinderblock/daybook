import { isRouteErrorResponse } from 'react-router';

import { requireOwner } from '../../src/auth.server.ts';
import { labelsOf } from '../../src/views.ts';
import { loadDay } from '../day.server.ts';
import { readView } from '../view.server.ts';
import type { Route } from './+types/day.view';

/** One more day for the feed. */
export async function loader({ request, params }: Route.LoaderArgs) {
  await requireOwner(request);
  return loadDay(params.date, labelsOf(await readView(request)));
}

/** Losing the connection while scrolling shouldn't take away the days already here. Null: it didn't load. */
export async function clientLoader({ serverLoader }: Route.ClientLoaderArgs) {
  try {
    return await serverLoader();
  } catch (error) {
    // Such as being sent to sign in.
    if (error instanceof Response || isRouteErrorResponse(error)) throw error;
    console.error(error);
    return null;
  }
}
