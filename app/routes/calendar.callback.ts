import { redirect } from 'react-router';

import { requireOwner } from '../../src/auth.server.ts';
import { calendars } from '../../src/calendars.server.ts';
import { Connecting, connecting } from '../calendar.server.ts';
import type { Connected } from '../components/Calendars.tsx';
import type { Route } from './+types/calendar.callback';

/** Back from Google, with a code to trade or a reason there is none. */
export async function loader({ request }: Route.LoaderArgs) {
  await requireOwner(request);
  if (!calendars) throw new Response('Not here', { status: 404 });
  const query = new URL(request.url).searchParams;
  const asked = Connecting.safeParse(await connecting.parse(request.headers.get('Cookie')));
  const headers = { 'Set-Cookie': await connecting.serialize('', { maxAge: 0 }) };
  const done = (how: Connected) => redirect(`/now?calendar=${how}`, { headers });

  if (!asked.success || query.get('state') !== asked.data.state) return done('failed');
  if (query.get('error') === 'access_denied') return done('declined');
  const code = query.get('code');
  if (!code) {
    console.error(`Connecting a calendar failed: Google said ${JSON.stringify(query.get('error'))}`);
    return done('failed');
  }
  try {
    return done((await calendars.connect(code, asked.data.verifier, Date.now())) ? 'yes' : 'declined');
  } catch (error) {
    console.error('Connecting a calendar failed:', error);
    return done('failed');
  }
}
