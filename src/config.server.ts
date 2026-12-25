/** Every setting comes from the environment, and a missing one stops the app at start. */
function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set. See .env.example.`);
  return value;
}

function origin(name: string): string {
  const value = need(name);
  const url = new URL(value);
  if (url.origin !== value) throw new Error(`${name} must be an origin with no path or trailing slash, not ${value}`);
  const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
  if (url.protocol !== 'https:' && !local) throw new Error(`${name} must be https (plain http only for localhost)`);
  return value;
}

const authSecret = need('AUTH_SECRET');
if (authSecret.length < 32) throw new Error('AUTH_SECRET must be at least 32 characters.');

/** Both or neither: half of a Google client can't work. */
function google(): { clientId: string; clientSecret: string } | null {
  if (!process.env.GOOGLE_CLIENT_ID && !process.env.GOOGLE_CLIENT_SECRET) return null;
  return { clientId: need('GOOGLE_CLIENT_ID'), clientSecret: need('GOOGLE_CLIENT_SECRET') };
}

/** Both or neither, for the same reason. */
function ideaDuJour(): { url: string; token: string } | null {
  if (!process.env.IDEA_DU_JOUR_URL && !process.env.IDEA_DU_JOUR_TOKEN) return null;
  return { url: origin('IDEA_DU_JOUR_URL'), token: need('IDEA_DU_JOUR_TOKEN') };
}

export const config = {
  publicBaseUrl: origin('PUBLIC_BASE_URL'),
  port: Number(need('PORT')),
  databasePath: need('DATABASE_PATH'),
  authSecret,
  timezone: need('TIMEZONE'),
  libreHoursUrl: origin('LIBREHOURS_URL'),
  libreHoursToken: need('LIBREHOURS_TOKEN'),
  /** Optional. Without it, calendars are hidden. */
  google: google(),
  /** Only for tests: one address that stands in for all of Google's. */
  googleTestUrl: process.env.GOOGLE_TEST_URL || null,
  /** Optional. Without it, there are no captures on the timeline. */
  ideaDuJour: ideaDuJour(),
  /** Optional. Without it, what Claude helps with is hidden. */
  anthropicApiKey: process.env.ANTHROPIC_API_KEY || null,
};
