import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

/** The production build, fresh databases, and stand-ins for LibreHours and Claude. Nothing here reaches the real ones. */
const PORT = Number(process.env.E2E_PORT ?? 4190);
const FAKE_PORT = PORT + 1;
const CLAUDE_PORT = PORT + 2;
const KEYLESS_PORT = PORT + 3;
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
};
/** The same app for someone without a Claude key. */
export const keylessEnv = {
  ...appEnv,
  PUBLIC_BASE_URL: `http://localhost:${KEYLESS_PORT}`,
  PORT: String(KEYLESS_PORT),
  DATABASE_PATH: `${process.env.E2E_DATABASE}.keyless.db`,
  ANTHROPIC_API_KEY: '',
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
    ...[appEnv, keylessEnv].map(env => ({
      command: 'bun server.ts',
      env,
      url: `${env.PUBLIC_BASE_URL}/health`,
      reuseExistingServer: false,
    })),
  ],
});
