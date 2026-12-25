import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

import { atClock, workDateOf } from './src/time.ts';

/** The production build, fresh databases, and stand-ins for LibreHours, Claude, Google, and idea-du-jour. Nothing here reaches the real ones. */
const PORT = Number(process.env.E2E_PORT ?? 4190);
const FAKE_PORT = PORT + 1;
const CLAUDE_PORT = PORT + 2;
const KEYLESS_PORT = PORT + 3;
const GOOGLE_PORT = PORT + 4;
const IDEAS_PORT = PORT + 5;
export const googleUrl = `http://127.0.0.1:${GOOGLE_PORT}`;
export const claudeUrl = `http://127.0.0.1:${CLAUDE_PORT}`;
// Set once in the main process; workers inherit it, and use it to make setup links and tokens.
process.env.E2E_DATABASE ??= join(tmpdir(), `daybook-e2e-${PORT}-${Date.now()}.db`);

export const appEnv = {
  PUBLIC_BASE_URL: `http://localhost:${PORT}`,
  PORT: String(PORT),
  DATABASE_PATH: process.env.E2E_DATABASE,
  AUTH_SECRET: 'e2e-only-secret-e2e-only-secret-e2e',
  TIMEZONE: 'America/Los_Angeles',
  LIBREHOURS_URL: `http://127.0.0.1:${FAKE_PORT}`,
  LIBREHOURS_TOKEN: 'lh_test',
  ANTHROPIC_API_KEY: 'sk-test',
  ANTHROPIC_BASE_URL: claudeUrl,
  GOOGLE_CLIENT_ID: 'client.example.com',
  GOOGLE_CLIENT_SECRET: 'google-secret',
  GOOGLE_TEST_URL: googleUrl,
  IDEA_DU_JOUR_URL: `http://127.0.0.1:${IDEAS_PORT}`,
  IDEA_DU_JOUR_TOKEN: 'idj_read_test',
};
/** A day with captures. They're read as the app starts, and only the last month's are. */
export const captureDay = workDateOf(Date.now() - 6 * 24 * 3_600_000, appEnv.TIMEZONE);
const captured = (id: string, hhmm: string, kind: string, title: string | null, body: string) => {
  const createdTs = atClock(captureDay, hhmm, appEnv.TIMEZONE);
  return { id, createdTs, kind, title, summary: null, body };
};
const items = [
  captured('one', '10:00', 'idea', 'A shorter bracket for the widget', ''),
  captured(
    'two',
    '10:05',
    'note',
    null,
    `The spare rollers are in the cabinet by the door, ${'and so are the belts, '.repeat(9)}`,
  ),
];

/** The same app for someone without a Claude key or a Google client. */
export const keylessEnv = {
  ...appEnv,
  PUBLIC_BASE_URL: `http://localhost:${KEYLESS_PORT}`,
  PORT: String(KEYLESS_PORT),
  DATABASE_PATH: `${process.env.E2E_DATABASE}.keyless.db`,
  ANTHROPIC_API_KEY: '',
  GOOGLE_CLIENT_ID: '',
  GOOGLE_CLIENT_SECRET: '',
  IDEA_DU_JOUR_URL: '',
  IDEA_DU_JOUR_TOKEN: '',
};

export default defineConfig({
  testDir: 'e2e',
  workers: 1,
  reporter: 'list',
  use: { baseURL: appEnv.PUBLIC_BASE_URL, trace: 'retain-on-failure' },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'], timezoneId: 'UTC' } }],
  webServer: [
    {
      command: 'bun src/testing/fake-librehours.ts',
      env: { FAKE_PORT: String(FAKE_PORT) },
      port: FAKE_PORT,
      reuseExistingServer: false,
    },
    {
      command: 'bun src/testing/fake-claude.ts',
      env: { FAKE_PORT: String(CLAUDE_PORT) },
      port: CLAUDE_PORT,
      reuseExistingServer: false,
    },
    {
      command: 'bun src/testing/fake-google.ts',
      env: { FAKE_PORT: String(GOOGLE_PORT) },
      port: GOOGLE_PORT,
      reuseExistingServer: false,
    },
    {
      command: 'bun src/testing/fake-idea-du-jour.ts',
      env: { FAKE_PORT: String(IDEAS_PORT), FAKE_ITEMS: JSON.stringify(items) },
      port: IDEAS_PORT,
      reuseExistingServer: false,
    },
    ...[appEnv, keylessEnv].map(env => ({
      command: 'bun server.ts',
      env,
      url: `${env.PUBLIC_BASE_URL}/health`,
      reuseExistingServer: false,
    })),
  ],
});
