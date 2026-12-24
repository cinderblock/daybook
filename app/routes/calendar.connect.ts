import { randomBytes } from 'node:crypto';

import { redirect } from 'react-router';

import { requireOwner } from '../../src/auth.server.ts';
import { calendars } from '../../src/calendars.server.ts';
import { connecting } from '../calendar.server.ts';
import type { Route } from './+types/calendar.connect';

/** Off to Google, to allow reading one account's calendars. */
export async function action({ request }: Route.ActionArgs) {
  await requireOwner(request);
  if (!calendars) throw new Response('Not here', { status: 404 });
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  return redirect(calendars.source.consentUrl(state, verifier), {
    headers: { 'Set-Cookie': await connecting.serialize({ state, verifier }) },
  });
}
