import { execFileSync } from 'node:child_process';

import { type Page, expect, test } from '@playwright/test';

import { appEnv } from '../playwright.config.ts';

const DAY = '2026-01-13';
const WIDGET = 'Acme:Widget';
const at = (hhmm: string) => `${DAY}T${hhmm}:00-08:00`;
const evidence = {
  spans: [
    { kind: 'place', start: at('07:00'), end: at('08:30'), label: 'Home' },
    { kind: 'travel', start: at('08:30'), end: at('09:00'), label: 'Driving' },
    { kind: 'place', start: at('09:00'), end: at('13:00'), label: 'Office', workplace: true },
    { kind: 'activity', start: at('07:20'), end: at('07:50'), label: 'speed test', job: WIDGET },
    { kind: 'activity', start: at('10:00'), end: at('11:00'), label: 'assembly', job: WIDGET },
    { kind: 'activity', start: at('11:00'), end: at('11:40'), label: 'guitar practice' },
  ],
  lines: [{ job: WIDGET, hours: 1.5, note: 'Assembly' }],
};

const cli = (script: string, ...args: string[]) =>
  execFileSync('bun', [`src/cli/${script}.ts`, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...appEnv },
  }).split(/\r?\n/)[0]!;

async function withPasskeys(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('WebAuthn.enable');
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      transport: 'internal',
      hasResidentKey: true,
      hasUserVerification: true,
      isUserVerified: true,
      automaticPresenceSimulation: true,
    },
  });
}

test('from a setup link to hours in LibreHours', async ({ page, request }) => {
  const problems: string[] = [];
  page.on('pageerror', e => problems.push(e.message));
  page.on('console', m => m.type() === 'error' && problems.push(m.text()));

  // Signed out, nothing shows.
  await page.goto(`/day/${DAY}`);
  await expect(page).toHaveURL(/\/signin$/);

  // The computer sends a day with a token that can't read it back.
  const headers = { Authorization: `Bearer ${cli('ingest-token', 'e2e')}` };
  const url = `/api/ingest/${DAY}`;
  expect((await request.put(url, { data: evidence })).status()).toBe(401);
  expect((await request.put(url, { data: { spans: [{}] }, headers })).status()).toBe(400);
  expect((await request.put(url, { data: evidence, headers })).status()).toBe(200);
  expect((await request.get(`/day/${DAY}`, { headers, maxRedirects: 0 })).status()).toBe(302);

  // A setup link makes a passkey and signs in.
  await withPasskeys(page);
  const link = cli('setup-link');
  await page.goto(link);
  await page.getByRole('button', { name: 'Create passkey' }).click();
  await expect(page.getByRole('heading', { name: 'Tuesday' })).toBeVisible();
  await expect(page.getByText('1.5 h, 2 gaps to fill')).toBeVisible();
  await page.screenshot({ path: 'test-results/day.png', fullPage: true });

  // The browser is on UTC, and times are still Pacific.
  await page.getByRole('button', { name: /9:00–10:00 AM Gap, 60 min/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('What was 9:00–10:00 AM?')).toBeVisible();
  await sheet.getByLabel('Find another job').fill('admin');
  await sheet.getByText('Administrative Work').click();
  await sheet.getByRole('button', { name: /Decrease/ }).click();
  await sheet.getByLabel('Note').fill('Set up the printer');
  await page.screenshot({ path: 'test-results/sheet.png' });
  await sheet.getByRole('button', { name: 'Add 0.75 h' }).click();
  await expect(page.getByText('2.25 h, 1 gap to fill')).toBeVisible();

  await page.getByRole('button', { name: /11:40 AM–1:00 PM Gap/ }).click();
  await sheet.getByRole('button', { name: 'Not work' }).click();
  await expect(page.getByText('2.25 h', { exact: true }).first()).toBeVisible();

  await page.getByRole('button', { name: `Edit ${WIDGET}` }).click();
  await sheet.getByRole('button', { name: /Increase/ }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Send 2.5 h to LibreHours' }).click();
  await expect(page.getByRole('link', { name: 'In LibreHours', exact: true })).toHaveCount(2);
  await page.screenshot({ path: 'test-results/sent.png', fullPage: true });

  // Sign out by forgetting the cookie; the passkey signs back in, and the link is spent.
  await page.context().clearCookies();
  await page.goto('/signin');
  await page.getByRole('button', { name: 'Sign in with a passkey' }).click();
  await expect(page.getByRole('heading', { name: 'Tuesday' })).toBeVisible();
  expect(problems).toEqual([]);

  await page.context().clearCookies();
  await page.goto('/signin');
  await page.goto(link);
  await page.getByRole('button', { name: 'Create passkey' }).click();
  await expect(page.getByRole('alert')).toContainText('used or has expired');
});

test('checking in for a while, then finishing early', async ({ page }) => {
  await withPasskeys(page);
  await page.goto(cli('setup-link'));
  await page.getByRole('button', { name: 'Create passkey' }).click();
  await page.getByRole('link', { name: 'Check in' }).click();
  await expect(page.getByRole('heading', { name: 'Check in' })).toBeVisible();
  await page.getByText('2 h', { exact: true }).click();
  await page.getByLabel('Note').fill('Soldering');
  await page.getByRole('button', { name: 'Widget' }).click();
  await expect(page.getByRole('status')).toContainText('Widget');
  await page.reload();
  await expect(page.getByText('Soldering')).toBeVisible();
  await page.screenshot({ path: 'test-results/now.png', fullPage: true });
  await page.getByRole('button', { name: 'Done now' }).click();
  await expect(page.getByText('Soldering')).toBeHidden();
  await page.getByRole('button', { name: 'Not work' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('status')).toBeHidden();
});

test('it can be installed, and says when it is offline', async ({ page, context, request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  for (const icon of manifest.icons) expect((await request.get(icon.src)).status()).toBe(200);
  await page.goto('/signin');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await context.setOffline(true);
  await page.goto('/signin');
  await expect(page.getByRole('heading', { name: "You're offline" })).toBeVisible();
});
