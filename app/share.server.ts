import { createCookie } from 'react-router';

import { config } from '../src/config.server.ts';

/** Holds a share link's code. Browsers send it only to `/shared`, and nothing else reads it. */
const cookie = createCookie('shared', {
  path: '/shared',
  httpOnly: true,
  sameSite: 'lax',
  secure: config.publicBaseUrl.startsWith('https:'),
});

export async function readCode(request: Request): Promise<string | null> {
  const code: unknown = await cookie.parse(request.headers.get('Cookie'));
  return typeof code === 'string' ? code : null;
}

/** The `Set-Cookie` that keeps a link open in this browser until the link ends. */
export const keepCode = (code: string, expires: Date): Promise<string> => cookie.serialize(code, { expires });
