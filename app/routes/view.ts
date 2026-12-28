import { data } from 'react-router';

import { requireOwner } from '../../src/auth.server.ts';
import { parseView } from '../../src/views.ts';
import { keepView } from '../view.server.ts';
import type { Route } from './+types/view';

/** Switch what this browser shows. The days on screen load again by themselves. */
export async function action({ request }: Route.ActionArgs) {
  await requireOwner(request);
  const view = parseView((await request.formData()).get('view'));
  return data(null, { headers: { 'Set-Cookie': await keepView(view) } });
}
