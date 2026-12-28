import { db } from '../../src/db.server.ts';
import { openShare } from '../../src/shares.ts';
import { keepCode } from '../share.server.ts';
import type { Route } from './+types/shared.open';

/** Trade a link's code for a cookie. The code comes in the body, so it's never in a server log. */
export async function action({ request }: Route.ActionArgs) {
  const code = await request.text();
  const share = openShare(db, code, Date.now());
  if (!share) return new Response(null, { status: 404 });
  return new Response(null, { status: 204, headers: { 'Set-Cookie': await keepCode(code, share.expiresAt) } });
}
