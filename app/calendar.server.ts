import { createCookie } from 'react-router';
import { z } from 'zod';

import { config } from '../src/config.server.ts';

/** Ties the answer from Google to the browser that asked. */
export const connecting = createCookie('calendar', {
  path: '/calendar',
  httpOnly: true,
  // Strict would hold it back on the way in from Google.
  sameSite: 'lax',
  secure: config.publicBaseUrl.startsWith('https:'),
  maxAge: 600,
  secrets: [config.authSecret],
});
export const Connecting = z.object({ state: z.string(), verifier: z.string() });
