import { createCookie } from 'react-router';

import { config } from '../src/config.server.ts';
import { type View, formatView, parseView } from '../src/views.ts';

/** Each browser keeps its own view: what a phone shows at the gym says nothing about the computer at work. */
const cookie = createCookie('view', {
  path: '/',
  httpOnly: true,
  sameSite: 'lax',
  secure: config.publicBaseUrl.startsWith('https:'),
  // As long as browsers allow.
  maxAge: 400 * 24 * 60 * 60,
});

export const readView = async (request: Request): Promise<View> =>
  parseView(await cookie.parse(request.headers.get('Cookie')));

/** The `Set-Cookie` that switches to a view. */
export const keepView = (view: View): Promise<string> => cookie.serialize(formatView(view));
