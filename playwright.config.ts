import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

/** The production build, a fresh database, and a stand-in LibreHours. Nothing here reaches the real one. */
const PORT = Number(process.env.E2E_PORT ?? 4190);
const FAKE_PORT = PORT + 1;
// Set once in the main process; workers inherit it, and use it to make setup links and tokens.
process.env.E2E_DATABASE ??= join(tmpdir(), `daybook-e2e-${Date.now()}.db`);

export const appEnv = {
  PUBLIC_BASE_URL: `http://localhost:${PORT}`,
  PORT: String(PORT),
  DATABASE_PATH: process.env.E2E_DATABASE,
  AUTH_SECRET: 'e2e-only-secret-e2e-only-secret-e2e',
  TIMEZONE: 'America/Los_Angeles',
  LIBREHOURS_URL: `http://127.0.0.1:${FAKE_PORT}`,
  LIBREHOURS_TOKEN: 'lh_test',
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
    { command: 'bun server.ts', env: appEnv, url: `${appEnv.PUBLIC_BASE_URL}/health`, reuseExistingServer: false },
  ],
});
