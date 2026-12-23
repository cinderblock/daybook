import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError } from 'better-auth/api';
import { redirect } from 'react-router';

import { config } from './config.server.ts';
import { db } from './db.server.ts';
import { OWNER_ID, schema } from './db/index.ts';
import { isLiveSecret, spendSecret } from './secrets.ts';

const refused = () => new APIError('FORBIDDEN', { message: 'That setup link has been used or has expired.' });

/** Passkeys only, and only for the owner: a new one needs a live setup link or an existing session. */
export const auth = betterAuth({
  appName: 'Daybook',
  baseURL: config.publicBaseUrl,
  secret: config.authSecret,
  telemetry: { enabled: false },
  database: drizzleAdapter(db, { provider: 'sqlite', schema }),
  session: { expiresIn: 60 * 60 * 24 * 60, updateAge: 60 * 60 * 24 },
  plugins: [
    passkey({
      rpID: new URL(config.publicBaseUrl).hostname,
      rpName: 'Daybook',
      origin: config.publicBaseUrl,
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      registration: {
        requireSession: false,
        resolveUser: ({ context }) => {
          if (!context || !isLiveSecret(db, 'setup', context)) throw refused();
          return { id: OWNER_ID, name: 'Daybook', displayName: 'Daybook' };
        },
        afterVerification: ({ context }) => {
          // With a session there is no link to spend.
          if (context && !spendSecret(db, 'setup', context)) throw refused();
        },
      },
    }),
  ],
});

export async function requireOwner(request: Request): Promise<void> {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session?.user.id !== OWNER_ID) throw redirect('/signin');
}
