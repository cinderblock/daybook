import { execFileSync } from 'node:child_process';

import { type Locator, type Page, expect, test } from '@playwright/test';

import { appEnv, captureDay, claudeUrl, googleUrl, keylessEnv } from '../playwright.config.ts';
import { googleEvent } from '../src/testing/fake-google.ts';
import { atClock, workDateOf } from '../src/time.ts';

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

const cli = (script: string, args: string[] = [], env = appEnv) =>
  execFileSync('bun', [`src/cli/${script}.ts`, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...env },
  }).split(/\r?\n/)[0]!;

/** One day of the feed. */
const dayIn = (page: Page, date: string) => page.getByRole('region', { name: date });
/** On a phone, a day's lists are folded away. */
const unfold = (day: Locator) => day.getByRole('button', { name: /^Hours, food, and workouts/ }).click();

async function signIn(page: Page, env = appEnv) {
  await withPasskeys(page);
  await page.goto(cli('setup-link', [], env));
  await page.getByRole('button', { name: 'Create passkey' }).click();
  // Leaving sooner would cut the sign-in short.
  await page.waitForURL(url => url.pathname !== '/setup');
}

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
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['e2e'])}` };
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

  await unfold(dayIn(page, DAY));
  await page.getByRole('button', { name: `Edit ${WIDGET}` }).click();
  await sheet.getByRole('button', { name: /Increase/ }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Send 2.5 h to LibreHours' }).click();
  await expect(page.getByRole('link', { name: 'In LibreHours', exact: true })).toHaveCount(2);
  await page.screenshot({ path: 'test-results/sent.png', fullPage: true });

  // From then on, a change goes there by itself.
  await page.getByRole('button', { name: `Edit ${WIDGET}` }).click();
  await sheet.getByRole('button', { name: /Increase/ }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toBeHidden();
  await expect(page.getByText('2.75 h', { exact: true }).first()).toBeVisible();
  await expect(page.getByRole('link', { name: 'In LibreHours', exact: true })).toHaveCount(2);
  await expect(page.getByRole('button', { name: /^Send/ })).toHaveCount(0);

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

test('the computer sends a finished day, and what is filled in after goes too', async ({ page, request }) => {
  const date = '2026-01-07';
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['e2e-send'])}` };
  const url = `/api/ingest/${date}`;
  const day = JSON.parse(JSON.stringify(evidence).replaceAll(DAY, date));
  expect((await request.post(`${url}/send`, { headers })).status()).toBe(404);
  await request.put(url, { data: { ...day, coveredTo: day.spans[0].end }, headers });
  expect((await request.post(`${url}/send`, { headers })).status()).toBe(409);
  await request.put(url, { data: day, headers });
  expect((await request.post(`${url}/send`)).status()).toBe(401);
  const sent = await request.post(`${url}/send`, { headers });
  const line = { job: WIDGET, hours: 1.5, note: 'Assembly', was: null, problem: null };
  expect(await sent.json()).toMatchObject({ lines: [line] });
  expect(await (await request.post(`${url}/send`, { headers })).json()).toMatchObject({ lines: [] });

  await signIn(page);
  await page.goto(`/day/${date}`);
  const shown = dayIn(page, date);
  await expect(shown.getByRole('button', { name: /^Send/ })).toHaveCount(0);
  await shown.getByRole('button', { name: /9:00–10:00 AM Gap, 60 min/ }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('Find another job').fill('widget');
  await sheet.getByText('Widget').first().click();
  await sheet.getByRole('button', { name: 'Add 1 h' }).click();
  await expect(shown.getByText('2.5 h, 1 gap to fill')).toBeVisible();
  await expect(shown.getByRole('button', { name: /^Send/ })).toHaveCount(0);

  // A correction from the computer reports what it was.
  const lines = [{ job: WIDGET, hours: 2, note: 'Assembly' }];
  await request.put(url, { data: { ...day, lines }, headers });
  expect(await (await request.post(`${url}/send`, { headers })).json()).toMatchObject({
    lines: [{ job: WIDGET, hours: 3, was: 2.5, problem: null }],
  });
});

test('filling a day in from plain words', async ({ page, request }) => {
  const day = '2026-01-14';
  const moved = JSON.parse(JSON.stringify(evidence).replaceAll(DAY, day));
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['words'])}` };
  expect((await request.put(`/api/ingest/${day}`, { data: moved, headers })).status()).toBe(200);
  await signIn(page);
  await page.goto(`/day/${day}`);
  const shown = dayIn(page, day);
  await expect(shown.getByText('1.5 h, 2 gaps to fill')).toBeVisible();
  await page.getByRole('button', { name: 'What happened?' }).click();

  const reply = {
    blocks: [
      { start: '09:00', end: '10:00', job: 2, note: 'Fixed the printer' },
      { start: '11:40', end: '13:00', job: null, note: 'Lunch' },
    ],
    question: null,
  };
  await request.post(`${claudeUrl}/next`, { data: { reply } });
  await page.getByLabel('Say what happened').fill('fixed the printer until 10, lunch at 11:40');
  await page.getByRole('button', { name: 'Suggest blocks' }).click();
  await expect(page.getByText('Fixed the printer', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/fill.png', fullPage: true });
  await page.getByRole('button', { name: 'Add 9:00–10:00 AM' }).click();
  await expect(shown.getByText('2.5 h, 1 gap to fill')).toBeVisible();
  await page.getByRole('button', { name: 'Add 11:40 AM–1:00 PM' }).click();
  await expect(shown.getByText('Not work: Lunch')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Added' })).toHaveCount(2);

  await request.post(`${claudeUrl}/next`, { data: { reply: { blocks: [], question: 'Which job was that?' } } });
  await page.getByRole('button', { name: 'Suggest blocks' }).click();
  await expect(page.getByText('Which job was that?')).toBeVisible();
  await request.post(`${claudeUrl}/next`, { data: { status: 400 } });
  await page.getByRole('button', { name: 'Suggest blocks' }).click();
  await expect(page.getByRole('alert')).toContainText('Claude refused the request');

  // Computer work that turns up later inside an answer is flagged, and the hours can be lowered there.
  const on = (hhmm: string) => at(hhmm).replace(DAY, day);
  const prompts = { kind: 'activity', start: on('09:30'), end: on('09:50'), label: 'prompts', job: WIDGET };
  const more = { ...moved, spans: [...moved.spans, prompts] };
  expect((await request.put(`/api/ingest/${day}`, { data: more, headers })).status()).toBe(200);
  await page.reload();
  await expect(page.getByText('Also recorded: Widget, 20 min')).toBeVisible();
  await page.screenshot({ path: 'test-results/overlap.png', fullPage: true });
  await page.getByRole('button', { name: /9:00–10:00 AM.*Also recorded/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByText('Widget, 20 min')).toBeVisible();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/overlap-sheet.png' });
  await sheet.getByRole('button', { name: /Decrease/ }).click();
  await sheet.getByRole('button', { name: 'Add 0.75 h' }).click();
  await expect(shown.getByText('2.25 h', { exact: true }).first()).toBeVisible();
});

test('food by hand, by photo, by receipt, and the usual', async ({ page, request }) => {
  await signIn(page);
  await page.goto('/now');
  await page.getByRole('button', { name: 'Not work' }).click();
  await page.getByRole('link', { name: 'Today' }).click();
  const today = dayIn(page, workDateOf(Date.now(), appEnv.TIMEZONE));
  await unfold(today);
  let food = today.getByRole('region', { name: /^Food/ });
  const sheet = page.getByRole('dialog');

  await food.getByRole('button', { name: 'Add food' }).click();
  await sheet.getByLabel('What was it?').fill('Bagel');
  await sheet.getByLabel('Calories', { exact: true }).fill('300');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(food.getByRole('heading')).toHaveText('Food, 300 kcal');

  // Tapping the usual adds it at once.
  await food.getByRole('button', { name: '+ Bagel' }).click();
  await expect(food.getByRole('heading')).toHaveText('Food, 600 kcal');

  const items = [
    { name: 'Burrito bowl', calories: 700 },
    { name: 'Soda', calories: 150 },
  ];
  const reply = { name: 'Burrito bowl and a soda', items, time: '12:30', question: null };
  await request.post(`${claudeUrl}/next`, { data: { reply } });
  await food.getByRole('button', { name: 'Add food' }).click();
  const chooser = page.waitForEvent('filechooser');
  await sheet.getByRole('button', { name: 'Take photo' }).click();
  await (await chooser).setFiles('public/icons/icon-512.png');
  await expect(sheet.getByRole('img', { name: 'What you ate' })).toBeVisible();
  await sheet.getByRole('button', { name: 'Estimate calories' }).click();
  await expect(sheet.getByLabel('Calories', { exact: true })).toHaveValue('850');
  await expect(sheet.getByLabel('What was it?')).toHaveValue('Burrito bowl and a soda');
  await page.screenshot({ path: 'test-results/food-sheet.png' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(food.getByRole('heading')).toHaveText('Food, 1,450 kcal');
  await expect(food.getByText('12:30 PM')).toBeVisible();

  await food.getByRole('button', { name: 'Edit Burrito bowl and a soda' }).click();
  await sheet.getByRole('button', { name: 'Remove' }).click();
  await expect(food.getByRole('heading')).toHaveText('Food, 600 kcal');

  // A receipt that came with a day, still without calories.
  const day = '2026-01-15';
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['food'])}` };
  const meals = [{ key: 'r1', at: `${day}T12:10:00-08:00`, name: 'Example Grill', items: [{ name: 'Burger' }] }];
  const sent = await request.put(`/api/ingest/${day}`, { data: { spans: [], lines: [], meals }, headers });
  expect(sent.status()).toBe(200);
  await page.goto(`/day/${day}`);
  await unfold(dayIn(page, day));
  food = dayIn(page, day).getByRole('region', { name: /^Food/ });
  await expect(food.getByText('No calories yet')).toBeVisible();
  await food.getByRole('button', { name: 'Edit Example Grill' }).click();
  await expect(sheet.getByLabel('What was it?')).toHaveValue('Example Grill: Burger');

  // The sender corrects it, without sending the day again.
  const alone = `/api/ingest/${day}/meals`;
  const data = { meals: [{ ...meals[0], name: 'Example Diner', calories: 650 }] };
  expect((await request.put(alone, { data })).status()).toBe(401);
  expect((await request.put(alone, { data: { meals: [] }, headers })).status()).toBe(400);
  expect(await (await request.put(alone, { data, headers })).json()).toMatchObject({ keptMeals: [] });
  await page.reload();
  await unfold(dayIn(page, day));
  await expect(food.getByRole('heading')).toHaveText('Food, 650 kcal');
  await expect(food.getByRole('button', { name: 'Edit Example Diner' })).toBeVisible();
});

test('sorting live activity into jobs', async ({ page, request }) => {
  const day = '2026-01-16';
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['live'])}` };
  const spans = [
    { kind: 'activity', start: `${day}T09:00:00-08:00`, end: `${day}T10:00:00-08:00`, label: 'widget-fw' },
    { kind: 'activity', start: `${day}T10:00:00-08:00`, end: `${day}T10:30:00-08:00`, label: 'guitar' },
  ];
  const data = { spans, lines: [], coveredTo: `${day}T10:40:00-08:00` };
  expect((await request.put(`/api/ingest/${day}`, { data, headers })).status()).toBe(200);
  await signIn(page);
  await page.goto(`/day/${day}`);
  await unfold(dayIn(page, day));
  const sorting = dayIn(page, day).getByRole('region', { name: 'Activity so far' });
  await expect(sorting.getByText('Not sorted yet')).toHaveCount(2);
  const activities = [
    { number: 1, kind: 'work', job: 1 },
    { number: 2, kind: 'unsure', job: null },
  ];
  await request.post(`${claudeUrl}/next`, { data: { reply: { activities } } });
  await sorting.getByRole('button', { name: 'Sort into jobs' }).click();
  await expect(page.getByText('Widget: widget-fw')).toBeVisible();
  await expect(sorting.getByText('Not sure')).toBeVisible();
  await page.screenshot({ path: 'test-results/sorting.png', fullPage: true });
  await sorting.getByRole('button', { name: 'Choose guitar' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Not work' }).click();
  await expect(sorting.getByText('Not work')).toBeVisible();
  const saved = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('/sort'));
  await sorting.getByText('Sort new activity automatically').click();
  await saved;
  await page.reload();
  await unfold(dayIn(page, day));
  await expect(sorting.getByRole('switch')).toBeChecked();
});

test('without a Claude key or a Google client, their parts are hidden and the rest works', async ({ page }) => {
  await signIn(page, keylessEnv);
  await page.goto(`${keylessEnv.PUBLIC_BASE_URL}/now`);
  await expect(page.getByRole('heading', { name: 'Check in' })).toBeVisible();
  await expect(page.getByLabel('Say what happened')).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Calendars' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Not work' }).click();
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByRole('button', { name: /Not work/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'What happened?' })).toHaveCount(0);
  await unfold(dayIn(page, workDateOf(Date.now(), appEnv.TIMEZONE)));
  await page.getByRole('button', { name: 'Add food' }).click();
  await expect(page.getByLabel('Calories', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Estimate calories' })).toHaveCount(0);
});

test('checking in for a while, then finishing early', async ({ page, request }) => {
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['check-in'])}` };
  expect((await request.put(`/api/ingest/${DAY}`, { data: evidence, headers })).status()).toBe(200);
  await signIn(page);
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

test('camera stills in a gap', async ({ page, request, playwright }) => {
  // Stills only last a few days, so this one is about yesterday.
  const day = workDateOf(Date.now() - 24 * 3_600_000, appEnv.TIMEZONE);
  const time = (hhmm: string) => atClock(day, hhmm, appEnv.TIMEZONE)!;
  const iso = (hhmm: string) => new Date(time(hhmm)).toISOString();
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['stills'])}` };
  const spans = [
    { kind: 'place', start: iso('09:00'), end: iso('11:00'), label: 'Office', workplace: true },
    { kind: 'activity', start: iso('09:00'), end: iso('10:00'), label: 'assembly', job: WIDGET },
  ];
  const send = async () => (await request.put(`/api/ingest/${day}`, { data: { spans, lines: [] }, headers })).json();
  expect((await send()).gaps).toEqual([{ start: time('10:00'), end: time('11:00'), stills: [] }]);

  await signIn(page);
  const data = await page.screenshot({ type: 'jpeg' });
  const still = (at: number) => `/api/ingest/${day}/stills/${at}`;
  expect((await request.put(still(time('10:20')), { data })).status()).toBe(401);
  expect((await request.put(still(time('10:20') - 48 * 3_600_000), { data, headers })).status()).toBe(404);
  expect((await request.put(still(time('10:20')), { data: 'text', headers })).status()).toBe(400);
  for (const t of ['09:30', '10:20', '10:40']) {
    expect((await request.put(still(time(t)), { data, headers })).status()).toBe(204);
  }
  expect((await send()).gaps[0].stills).toEqual([time('10:20'), time('10:40')]);

  await page.goto(`/day/${day}`);
  await dayIn(page, day)
    .getByRole('button', { name: /10:00–11:00 AM Gap/ })
    .click();
  const pictures = page.getByRole('list', { name: 'Camera pictures' });
  await expect(pictures.getByRole('listitem')).toHaveText(['10:20 AM', '10:40 AM']);
  const first = pictures.getByAltText('The camera at 10:20 AM');
  await expect.poll(() => first.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/stills.png' });

  // The token that sends them can't open them, and neither can anyone signed out.
  const path = `/day/${day}/still/${time('10:20')}`;
  const opened = await page.request.get(path);
  expect([opened.status(), opened.headers()['cache-control']]).toEqual([200, 'private, no-store']);
  const stranger = await playwright.request.newContext({ baseURL: appEnv.PUBLIC_BASE_URL, extraHTTPHeaders: headers });
  expect((await stranger.get(path, { maxRedirects: 0 })).status()).toBe(302);
  await stranger.dispose();
});

test('connecting a calendar, and filling a gap from an event', async ({ page, request }) => {
  const problems: string[] = [];
  page.on('pageerror', e => problems.push(e.message));
  // Only the last month is read. Another test has yesterday.
  const day = workDateOf(Date.now() - 3 * 24 * 3_600_000, appEnv.TIMEZONE);
  const time = (hhmm: string) => atClock(day, hhmm, appEnv.TIMEZONE)!;
  const iso = (hhmm: string) => new Date(time(hhmm)).toISOString();
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['calendar'])}` };
  const spans = [{ kind: 'place', start: iso('09:00'), end: iso('12:00'), label: 'Office', workplace: true }];
  expect((await request.put(`/api/ingest/${day}`, { data: { spans, lines: [] }, headers })).status()).toBe(200);
  const me = 'me@example.com';
  const account = {
    calendars: [
      { id: me, summary: me, primary: true },
      { id: 'team', summary: 'Team' },
    ],
    events: {
      [me]: [googleEvent('Design review', iso('10:00'), iso('11:00'))],
      team: [googleEvent('Site call', iso('13:00'), iso('14:00'))],
    },
  };
  await request.post(`${googleUrl}/accounts`, { data: { [me]: account } });

  await signIn(page);
  await page.goto('/now');
  const section = page.getByRole('region', { name: 'Calendars' });
  await section.getByRole('button', { name: 'Connect a Google account' }).click();
  await expect(page).toHaveURL(/\/now\?calendar=yes$/);
  await expect(section.getByRole('switch', { name: me })).toBeChecked();
  const team = section.getByRole('switch', { name: 'Team' });
  await expect(team).not.toBeChecked();
  await section.getByRole('button', { name: `Turn all on for ${me}` }).click();
  await expect(team).toBeChecked();
  await section.getByRole('button', { name: `Turn all off for ${me}` }).click();
  await expect(section.getByRole('switch', { checked: true })).toHaveCount(0);
  await section.getByRole('button', { name: `Turn all on for ${me}` }).click();
  await expect(team).toBeChecked();
  const saved = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('/now'));
  await section.getByText('Team', { exact: true }).click();
  await saved;
  await page.reload();
  await expect(team).not.toBeChecked();
  const again = page.waitForResponse(r => r.request().method() === 'POST' && r.url().includes('/now'));
  await section.getByText('Team', { exact: true }).click();
  await again;
  await page.reload();
  await expect(team).toBeChecked();
  await page.screenshot({ path: 'test-results/calendars.png', fullPage: true });

  // The gap is three hours, and the event says what one of them was.
  await page.goto(`/day/${day}`);
  await expect(dayIn(page, day).getByText('0 h, 1 gap to fill')).toBeVisible();
  await page.screenshot({ path: 'test-results/calendar-day.png', fullPage: true });
  await page.getByRole('button', { name: /9:00 AM–12:00 PM Gap/ }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('Note')).toHaveValue('Design review');
  await sheet.getByText('The whole gap').click();
  await expect(sheet.getByLabel('Note')).toHaveValue('');
  await sheet.getByText('Design review').click();
  await sheet.getByLabel('Find another job').fill('widget');
  await sheet.getByText('Widget').click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/calendar-sheet.png' });
  await sheet.getByRole('button', { name: 'Add 1 h' }).click();
  await expect(dayIn(page, day).getByText('1 h, 2 gaps to fill')).toBeVisible();
  await expect(page.getByRole('button', { name: /10:00–11:00 AM Widget: Design review/ })).toBeVisible();

  // A nudge opens an event that was somewhere else.
  await page.goto(`/day/${day}?event=${time('13:00')}`);
  await expect(sheet.getByText('What was 1:00–2:00 PM?')).toBeVisible();
  await sheet.getByRole('button', { name: 'Not work' }).click();
  await expect(page.getByText('Not work: Site call')).toBeVisible();

  // An answer nobody asked for connects nothing.
  await page.goto('/calendar/callback?code=x&state=y');
  await expect(section.getByRole('alert')).toContainText('nothing was connected');
  await section.getByRole('button', { name: `Disconnect ${me}` }).click();
  await expect(section.getByRole('switch')).toHaveCount(0);
  expect(problems).toEqual([]);
});

test('what was captured in a gap shows beside it', async ({ page, request }) => {
  const iso = (hhmm: string) => new Date(atClock(captureDay, hhmm, appEnv.TIMEZONE)!).toISOString();
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['captures'])}` };
  const spans = [{ kind: 'place', start: iso('09:00'), end: iso('12:00'), label: 'Office', workplace: true }];
  const sent = await request.put(`/api/ingest/${captureDay}`, { data: { spans, lines: [] }, headers });
  expect(sent.status()).toBe(200);
  await signIn(page);
  await page.goto(`/day/${captureDay}`);
  const day = dayIn(page, captureDay);
  await expect(day.getByText('0 h, 1 gap to fill')).toBeVisible();
  const idea = day.getByRole('link', { name: '10:00 AM idea: A shorter bracket for the widget' });
  await expect(idea).toHaveAttribute('href', `${appEnv.IDEA_DU_JOUR_URL}/items/one`);
  await expect(day.getByRole('link', { name: /10:05 AM note: The spare rollers .*…$/ })).toBeVisible();
  await expect(page.getByText('Captures may be missing')).toHaveCount(0);
  // Until the days around it have loaded, a screenshot can catch the page mid-scroll.
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/captures.png' });
});

test('sleep, between one day and the next', async ({ page, request }) => {
  const [monday, tuesday] = ['2026-02-02', '2026-02-03'];
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['sleep'])}` };
  const send = async (day: string, start: string, end: string) => {
    const spans = [{ kind: 'activity', start: `${start}:00-08:00`, end: `${end}:00-08:00`, label: 'guitar' }];
    expect((await request.put(`/api/ingest/${day}`, { data: { spans, lines: [] }, headers })).status()).toBe(200);
  };
  await send(monday, `${monday}T20:00`, `${monday}T22:30`);
  await send(tuesday, `${tuesday}T09:00`, `${tuesday}T10:00`);
  await signIn(page);
  await page.goto(`/day/${tuesday}`);
  const night = dayIn(page, tuesday).getByRole('list', { name: 'Night before' });
  const sheet = page.getByRole('dialog');
  await page.screenshot({ path: 'test-results/sleep-guess.png' });

  await night.getByRole('button', { name: '10:30 PM–9:00 AM Quiet 10 h 30 min Asleep?' }).click();
  await sheet.getByRole('spinbutton', { name: /hour.*Fell asleep/ }).fill('11');
  await sheet.getByRole('spinbutton', { name: /hour.*Woke up/ }).fill('7');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/sleep-sheet.png' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(night.getByRole('button', { name: /11:30 PM–7:00 AM Slept 7 h 30 min/ })).toBeVisible();
  await expect(night.getByRole('listitem')).toHaveText(['54 min skipped', /Slept/, '1 h 54 min skipped']);
  await expect(sheet).toHaveCount(0);
  await page.screenshot({ path: 'test-results/sleep.png' });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.screenshot({ path: 'test-results/sleep-wide-dark.png' });

  await night.getByRole('button', { name: /Slept/ }).click();
  await expect(sheet.getByText('7-day average: 7 h 30 min (1 night)')).toBeVisible();
  await sheet.getByRole('button', { name: 'Remove' }).click();
  await expect(night.getByRole('button', { name: /Asleep\?/ })).toBeVisible();

  // Measured, instead of guessed.
  const measured = { start: `${monday}T23:00:00-08:00`, end: `${tuesday}T06:30:00-08:00`, detail: 'Woke up twice' };
  const url = `/api/ingest/${tuesday}/night`;
  expect((await request.put(url, { data: measured })).status()).toBe(401);
  expect((await request.put(url, { data: { ...measured, end: measured.start }, headers })).status()).toBe(400);
  expect((await request.put(url, { data: measured, headers })).status()).toBe(200);
  await page.reload();
  await expect(night.getByRole('button', { name: /11:00 PM–6:30 AM Slept 7 h 30 min.*Woke up twice/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/sleep-measured.png' });
  await night.getByRole('button', { name: /Slept/ }).click();
  await expect(sheet.getByRole('button', { name: 'Remove' })).toHaveCount(0);
  await sheet.getByRole('spinbutton', { name: /hour.*Woke up/ }).fill('5');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(night.getByRole('button', { name: /11:00 PM–5:30 AM Slept/ })).toBeVisible();
  await expect(sheet).toHaveCount(0);
  await night.getByRole('button', { name: /Slept/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/sleep-measured-sheet.png' });
  await sheet.getByRole('button', { name: 'Use measured times' }).click();
  await expect(night.getByRole('button', { name: /11:00 PM–6:30 AM Slept/ })).toBeVisible();
});

test('scrolling through days', async ({ page, request, context }) => {
  const problems: string[] = [];
  page.on('pageerror', e => problems.push(e.message));
  // Long before the other tests' days, so these are the start of the feed.
  const days = Array.from({ length: 12 }, (_, i) => `2025-03-${String(i + 10)}`);
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['feed'])}` };
  for (const [i, day] of days.entries()) {
    const on = (hhmm: string) => new Date(atClock(day, hhmm, appEnv.TIMEZONE)!).toISOString();
    const spans = [
      { kind: 'place', start: on('09:00'), end: on('17:00'), label: 'Office', workplace: true },
      // Only the 2nd and the 9th have a gap.
      {
        kind: 'activity',
        start: on('09:00'),
        end: on(i === 1 || i === 8 ? '15:00' : '17:00'),
        label: 'assembly',
        job: WIDGET,
      },
    ];
    const lines = [{ job: WIDGET, hours: 6, note: '' }];
    expect((await request.put(`/api/ingest/${day}`, { data: { spans, lines }, headers })).status()).toBe(200);
  }
  await signIn(page);
  const top = (date: string) => dayIn(page, date).evaluate(d => Math.round(d.getBoundingClientRect().top));

  // Days load above and below, and the one that was opened stays put.
  await page.goto(`/day/${days[6]}`);
  await expect(dayIn(page, days[5]!)).toBeAttached();
  await expect(dayIn(page, days[7]!)).toBeAttached();
  await expect(dayIn(page, days[5]!).getByText('Loading…')).toHaveCount(0);
  await page.waitForTimeout(500);
  expect(Math.abs((await top(days[6]!)) - 16)).toBeLessThanOrEqual(1);
  expect(await dayIn(page, days[0]!).count()).toBe(0);
  await page.screenshot({ path: 'test-results/feed.png' });

  // Scrolling up reaches the first day. The address keeps up.
  await page.mouse.move(200, 400);
  for (let i = 0; i < 60 && !page.url().endsWith(days[0]!); i++) {
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(50);
  }
  await expect(page).toHaveURL(new RegExp(`/day/${days[0]}$`));
  await expect(dayIn(page, days[0]!)).toBeVisible();

  // Work goes to the day it's done on, not the one the page was opened at.
  await page.getByRole('button', { name: 'Later day with a gap' }).click();
  await expect(page).toHaveURL(new RegExp(`/day/${days[1]}$`));
  await page.screenshot({ path: 'test-results/feed-jump.png' });
  await dayIn(page, days[1]!)
    .getByRole('button', { name: /Gap, 120 min/ })
    .click();
  await page.getByRole('dialog').getByRole('button', { name: 'Not work' }).click();
  await expect(dayIn(page, days[1]!).getByText('6 h', { exact: true }).first()).toBeVisible();
  await expect(dayIn(page, days[6]!).getByRole('button', { name: /Not work/ })).toHaveCount(0);
  // Filling the gap doesn't move on to the next one.
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(new RegExp(`/day/${days[1]}$`));
  await page.getByRole('button', { name: 'Earlier day with a gap' }).click();
  await expect(page.getByText('No earlier gaps')).toBeVisible();

  // Reloading, and coming back from another page, open the day that was on screen.
  await page.getByRole('button', { name: 'Later day with a gap' }).click();
  await expect(page).toHaveURL(new RegExp(`/day/${days[8]}$`));
  await page.reload();
  await expect(dayIn(page, days[7]!)).toBeAttached();
  await page.waitForTimeout(500);
  await expect(page).toHaveURL(new RegExp(`/day/${days[8]}$`));
  await expect(dayIn(page, days[8]!).getByRole('heading', { level: 2 })).toBeInViewport();
  await page.getByRole('link', { name: 'Check in' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toBeInViewport();
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(`/day/${days[8]}$`));
  await expect(dayIn(page, days[8]!).getByRole('heading', { level: 2 })).toBeInViewport();

  // From far away, a jump opens the feed there.
  expect((await request.put(`/api/ingest/${DAY}`, { data: evidence, headers })).status()).toBe(200);
  await page.goto(`/day/${DAY}`);
  await expect(dayIn(page, DAY).getByRole('heading', { level: 2 })).toBeVisible();
  await page.goto(`/day/${days[11]}`);
  await page.getByRole('button', { name: 'Earlier day with a gap' }).click();
  await expect(page).toHaveURL(new RegExp(`/day/${days[8]}$`));

  // Losing the connection leaves what's here, and says which day didn't load.
  await page.goto(`/day/${days[6]}`);
  await expect(dayIn(page, days[5]!).getByText('Loading…')).toHaveCount(0);
  await page.waitForTimeout(500);
  await context.setOffline(true);
  for (let i = 0; i < 40 && !(await page.getByText("Couldn't load.").count()); i++) {
    await page.mouse.wheel(0, -400);
    await page.waitForTimeout(50);
  }
  await expect(dayIn(page, days[6]!)).toBeAttached();
  await context.setOffline(false);
  await page.getByRole('button', { name: 'Try again' }).first().click();
  await expect(page.getByText("Couldn't load.")).toHaveCount(0);

  // The bottom bar fits a narrow phone, with no button's words cut off.
  await page.setViewportSize({ width: 375, height: 667 });
  const bar = page.getByRole('navigation', { name: 'Days' });
  await bar.getByRole('button', { name: 'Filter' }).click();
  await expect(bar.getByRole('button', { name: 'Personal' })).toBeVisible();
  // A screenshot taken just as a day loads above comes out blank. What the browser draws doesn't.
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/feed-narrow.png' });
  expect(
    await bar.locator('a, button, label, a *, button *').evaluateAll(all => {
      const fits = (e: Element) => {
        const { left, right } = e.getBoundingClientRect();
        return e.scrollWidth <= e.clientWidth && left >= 12 && right <= innerWidth - 12;
      };
      return all.filter(e => e.clientWidth && !fits(e)).map(e => e.textContent);
    }),
  ).toEqual([]);

  await page.setViewportSize({ width: 1280, height: 800 });
  // More than once: whether a scroll gets in between a day appearing and the correction for it is down to timing.
  for (const i of [8, 5, 7, 4, 8]) {
    await page.goto(`/day/${days[i]}`);
    await expect(dayIn(page, days[i - 1]!)).toBeAttached();
    await page.waitForTimeout(500);
    expect(Math.abs((await top(days[i]!)) - 16)).toBeLessThanOrEqual(1);
  }
  await page.screenshot({ path: 'test-results/feed-wide.png' });
  expect(problems).toEqual([]);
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

test('saying what just finished, the latest first', async ({ page, request }) => {
  const now = Date.now();
  const today = workDateOf(now, appEnv.TIMEZONE);
  test.skip(now - atClock(today, '06:00', appEnv.TIMEZONE)! < 2 * 3_600_000, 'The day has only just begun');
  const iso = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
  const stay = { kind: 'place', start: iso(80), end: iso(0), label: 'Workshop', workplace: true };
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['recent'], keylessEnv)}` };
  const url = keylessEnv.PUBLIC_BASE_URL;
  const data = { spans: [stay], lines: [], coveredTo: iso(0) };
  expect((await request.put(`${url}/api/ingest/${today}`, { data, headers })).status()).toBe(200);

  await signIn(page, keylessEnv);
  await page.goto(`${url}/now`);
  // An earlier test may have left a plan running here.
  const running = page.getByRole('button', { name: 'Done now' });
  await expect(page.getByLabel('Note')).toBeVisible();
  if (await running.isVisible()) {
    await running.click();
    await expect(running).toBeHidden();
  }
  await page.getByText('Just finished', { exact: true }).click();
  await page.getByText('30 min', { exact: true }).click();
  await page.getByLabel('Note').fill('Sorted screws');
  await page.screenshot({ path: 'test-results/just-finished.png', fullPage: true });
  await page.getByRole('button', { name: 'Not work' }).click();
  await expect(page.getByRole('status')).toContainText('Not work');
  await expect(page.getByLabel('Note')).toHaveValue('');

  await expect(page.getByText(/^Ending at \d/)).toBeVisible();
  await page.getByText(/^From .* \(Workshop\)$/).click();
  await page.getByLabel('Note').fill('Built a shelf');
  await page.screenshot({ path: 'test-results/just-finished-before.png', fullPage: true });
  await page.getByRole('button', { name: 'Not work' }).click();
  await expect(page.getByLabel('Note')).toHaveValue('');
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByText('Not work: Sorted screws')).toBeVisible();
  await expect(page.getByText('Not work: Built a shelf')).toBeVisible();
});

test('writing what just finished, to sort later', async ({ page, request }) => {
  const url = keylessEnv.PUBLIC_BASE_URL;
  const today = workDateOf(Date.now(), appEnv.TIMEZONE);
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['review'], keylessEnv)}` };
  await signIn(page, keylessEnv);
  await page.goto(`${url}/now`);
  await page.getByText('Just finished', { exact: true }).click();
  const words = page.getByLabel('What did you do?');
  await words.fill('Not this');
  await page.getByRole('button', { name: 'Save to sort later' }).click();
  await expect(words).toHaveValue('');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByRole('button', { name: 'Undo' })).toBeHidden();
  for (const text of ['Printer, then cleaning', 'Emails']) {
    await words.fill(text);
    await page.getByRole('button', { name: 'Save to sort later' }).click();
    await expect(words).toHaveValue('');
  }
  await page.screenshot({ path: 'test-results/write-it.png', fullPage: true });

  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByText(/2 notes to sort/)).toBeVisible();
  await expect(page.getByText('Not this')).toBeHidden();
  await page.getByRole('button', { name: /To sort: Printer/ }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/to-sort.png' });
  await page.getByRole('button', { name: 'Mark as sorted' }).click();
  await expect(page.getByText(/1 note to sort/)).toBeVisible();

  // The other one is sorted by whoever sends the day.
  const address = `${url}/api/ingest/${today}`;
  expect((await request.get(address)).status()).toBe(401);
  const { unsorted } = await (await request.get(address, { headers })).json();
  expect(unsorted).toMatchObject([{ text: 'Emails' }]);
  const data = { spans: [], lines: [], sorted: [unsorted[0].id] };
  expect((await request.put(address, { data, headers })).status()).toBe(200);
  await page.reload();
  await expect(page.getByText(/to sort/)).toHaveCount(0);

  // One written somewhere else arrives with the day, and only once.
  const note = { id: crypto.randomUUID(), at: new Date().toISOString(), text: 'Swapped the belt' };
  const again = { data: { spans: [], lines: [], notes: [note] }, headers };
  expect((await request.put(address, again)).status()).toBe(200);
  await page.reload();
  await page.getByRole('button', { name: /To sort: Swapped the belt/ }).click();
  await page.getByRole('button', { name: 'Mark as sorted' }).click();
  await expect(page.getByText(/to sort/)).toHaveCount(0);
  expect((await request.put(address, again)).status()).toBe(200);
  const after = await (await request.get(address, { headers })).json();
  expect(after.unsorted).toEqual([]);
  expect(after.sorted).toContain(note.id);
});

test('writing what just finished, with suggestions', async ({ page, request }) => {
  const now = Date.now();
  const today = workDateOf(now, appEnv.TIMEZONE);
  test.skip(now - atClock(today, '06:00', appEnv.TIMEZONE)! < 2 * 3_600_000, 'The day has only just begun');
  await signIn(page);
  await page.goto('/now');
  const running = page.getByRole('button', { name: 'Done now' });
  if (await running.isVisible()) await running.click();
  await page.getByText('Just finished', { exact: true }).click();
  const words = page.getByLabel('What did you do?');
  await words.fill('fixed the printer, cleaning before that');

  // An error loses nothing: it's saved first.
  await request.post(`${claudeUrl}/next`, { data: { status: 400 } });
  await page.getByRole('button', { name: 'Save and suggest blocks' }).click();
  await expect(page.getByRole('alert')).toContainText('Claude refused the request');
  await expect(page.getByText(/^Saved\. It stays/)).toBeVisible();

  const reply = {
    blocks: [
      { start: '06:10', end: '07:00', job: null, note: 'Cleaning' },
      { start: '07:00', end: '07:30', job: 1, note: 'Fixed the printer' },
    ],
    question: null,
  };
  await request.post(`${claudeUrl}/next`, { data: { reply } });
  await page.getByRole('button', { name: 'Update and suggest again' }).click();
  await page.getByRole('button', { name: 'Add 6:10–7:00 AM' }).click();
  await page.screenshot({ path: 'test-results/write-it-suggested.png', fullPage: true });
  await expect(page.getByText(/^Saved\. It stays/)).toBeVisible();
  await page.getByRole('button', { name: 'Add 7:00–7:30 AM' }).click();
  await expect(page.getByText('Saved and sorted.')).toBeVisible();
  await page.getByRole('link', { name: 'Today' }).click();
  await expect(page.getByText('Not work: Cleaning')).toBeVisible();
  await expect(page.getByText(/to sort/)).toHaveCount(0);
});

test('showing only some of a day', async ({ page, request, context }) => {
  const problems: string[] = [];
  page.on('pageerror', e => problems.push(e.message));
  // Lately, so a workout on one is offered on the other.
  const [before, day] = [10, 9].map(ago => workDateOf(Date.now() - ago * 24 * 3_600_000, appEnv.TIMEZONE)) as [
    string,
    string,
  ];
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['views'])}` };
  for (const date of [before, day]) {
    const on = (hhmm: string) => new Date(atClock(date, hhmm, appEnv.TIMEZONE)!).toISOString();
    const clock = (time: string) => on(time.slice(11, 16));
    const moved = { ...evidence, spans: evidence.spans.map(s => ({ ...s, start: clock(s.start), end: clock(s.end) })) };
    const meals = [{ key: `views-${date}`, at: on('12:10'), name: 'Example Grill', calories: 640 }];
    const sent = await request.put(`/api/ingest/${date}`, { data: { ...moved, meals }, headers });
    expect(sent.status()).toBe(200);
  }
  await signIn(page);
  await page.goto(`/day/${day}`);
  const shown = dayIn(page, day);
  const bar = page.getByRole('navigation', { name: 'Days' });
  const view = bar.getByRole('radiogroup', { name: 'View' });
  await expect(view.getByRole('radio', { name: 'Everything' })).toBeChecked();
  await expect(dayIn(page, before).getByText('Loading…')).toHaveCount(0);

  // A workout, by hand, and again the next time.
  await unfold(shown);
  const sheet = page.getByRole('dialog');
  const add = async (hour: string, until: string) => {
    await sheet.getByRole('spinbutton', { name: /hour.*Started/ }).fill(hour);
    await sheet.getByRole('spinbutton', { name: /minute.*Started/ }).fill('00');
    await sheet.getByRole('spinbutton', { name: /AM.*Started/ }).press('a');
    await sheet.getByRole('spinbutton', { name: /hour.*Ended/ }).fill(until);
    await sheet.getByRole('spinbutton', { name: /minute.*Ended/ }).fill('45');
    await sheet.getByRole('spinbutton', { name: /AM.*Ended/ }).press('a');
  };
  await shown.getByRole('button', { name: 'Add workout' }).click();
  await sheet.getByLabel('What did you do?').fill('Rowing, 5 x 500 m');
  await add('9', '8');
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet.getByRole('alert')).toHaveText('The end must be after the start.');
  await add('9', '9');
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/workout-sheet.png' });
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(shown.getByText('9:00–9:45 AM Workout: Rowing, 5 x 500 m')).toBeVisible();
  // It accounts for most of the first gap.
  await expect(shown.getByRole('button', { name: /9:45–10:00 AM Gap, 15 min/ })).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/workout-day.png', fullPage: true });
  await unfold(dayIn(page, before));
  await dayIn(page, before).getByRole('button', { name: '+ Rowing, 5 x 500 m' }).click();
  await sheet.getByRole('button', { name: 'Save' }).click();
  await expect(dayIn(page, before).getByText(/Workout: Rowing/)).toBeVisible();

  // Work keeps the hours, the gaps, and Send, and leaves out food and sleep.
  await view.getByText('Work', { exact: true }).click();
  await expect(shown.getByRole('button', { name: /^Hours/ })).not.toContainText(/food|workouts/);
  await expect(shown.getByText('1.5 h, 2 gaps to fill')).toBeVisible();
  await expect(shown.getByRole('button', { name: /^Send/ })).toBeVisible();
  await expect(shown).not.toContainText(/Rowing|Grill/);
  await expect(shown.getByText('To-dos hidden')).toHaveCount(0);
  await expect(page.getByText(/Add sleep|Asleep\?/)).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/view-work.png' });

  // A trainer sees food and workouts, on every day, and that's all the browser is given.
  await view.getByText('Trainer', { exact: true }).click();
  await expect(shown.getByText('Example Grill').first()).toBeVisible();
  await expect(shown.getByText('640 kcal, 1 workout')).toBeVisible();
  await expect(shown.getByText('To-dos hidden')).toBeVisible();
  for (const date of [before, day]) {
    await expect(dayIn(page, date)).not.toContainText(/Widget|Office|Home|guitar|gap|Send|1\.5 h/);
  }
  await expect(bar.getByRole('button')).toHaveText([/Filter/]);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/view-trainer.png' });
  for (const path of [`/day/${day}`, `/day/${before}/view.data`]) {
    const body = await (await page.request.get(path)).text();
    expect(body).toContain('Example Grill');
    expect(body).not.toMatch(/Acme|Office|guitar|assembly/i);
  }

  // It's kept, and one label can be added to it.
  await page.reload();
  await expect(view.getByRole('radio', { name: 'Trainer' })).toBeChecked();
  await bar.getByRole('button', { name: 'Filter' }).click();
  await bar.getByRole('button', { name: 'Personal' }).click();
  await expect(shown.getByText('guitar practice')).toBeVisible();
  await expect(shown).not.toContainText(/Widget|Office/);
  await expect(view.getByRole('radio', { checked: true })).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/view-filter.png' });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/view-filter-wide.png' });

  // A nudge asks about something, so it shows everything. After that, a view can be picked again.
  await page.goto(`/day/${day}?nudge=`);
  await expect(view.getByRole('radio', { name: 'Everything' })).toBeChecked();
  await expect(page).toHaveURL(new RegExp(`/day/${day}$`));
  await view.getByText('Trainer', { exact: true }).click();
  await expect(shown.getByText('To-dos hidden')).toBeVisible();
  await page.screenshot({ path: 'test-results/view-trainer-wide.png' });

  // Signed out, a view can't be changed.
  await context.clearCookies();
  const refused = await page.request.post('/view', { form: { view: 'except:' }, maxRedirects: 0 });
  expect(refused.headers()['set-cookie'] ?? '').not.toContain('view=');
  expect(problems).toEqual([]);
});

test('a share link shows food and workouts, and opens nothing else', async ({ page, request, browser }) => {
  const day = workDateOf(Date.now() - 8 * 24 * 3_600_000, appEnv.TIMEZONE);
  const on = (hhmm: string) => new Date(atClock(day, hhmm, appEnv.TIMEZONE)!).toISOString();
  const spans = [
    { kind: 'place', start: on('09:00'), end: on('13:00'), label: 'Office', workplace: true },
    { kind: 'activity', start: on('10:00'), end: on('11:00'), label: 'assembly', job: WIDGET },
  ];
  const items = [
    { name: 'Rice bowl', calories: 550 },
    { name: 'Iced tea', calories: 90 },
  ];
  const meals = [{ key: `share-${day}`, at: on('12:10'), name: 'Sample Kitchen', calories: 640, items }];
  const lines = [{ job: WIDGET, hours: 1, note: 'Assembly' }];
  const headers = { Authorization: `Bearer ${cli('ingest-token', ['share'])}` };
  const sent = await request.put(`/api/ingest/${day}`, { data: { spans, lines, meals }, headers });
  expect(sent.status()).toBe(200);
  await signIn(page);
  const workout = { intent: 'save', id: '', what: 'Rowing, 5 x 500 m', start: '07:00', end: '07:45' };
  const origin = { Origin: appEnv.PUBLIC_BASE_URL };
  expect((await page.request.post(`/day/${day}/workout`, { form: workout, headers: origin })).ok()).toBe(true);

  // One without restaurant names, and one with.
  await page.goto('/now');
  const links = page.getByRole('region', { name: 'Share links' });
  const make = async (name: string, restaurants: boolean) => {
    await links.getByRole('button', { name: 'New share link' }).click();
    await links.getByLabel('Who is it for?').fill(name);
    if (restaurants) await links.getByText('Show restaurant names').click();
    await page.screenshot({ path: 'test-results/share-new.png', fullPage: true });
    await links.getByRole('button', { name: 'Make link' }).click();
    await expect(links.getByRole('button', { name: `Turn off ${name}` })).toBeVisible();
    return (await links.getByText(/\/shared#bfv_/).textContent())!;
  };
  const plain = await make('Coach', false);
  await expect(links.getByText(/^Not opened yet\. Works until \w+ \d+\.$/)).toBeVisible();
  await links.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/share-made.png', fullPage: true });
  const named = await make('Partner', true);
  expect(named).not.toBe(plain);
  await page.reload();
  await expect(links.getByText(/\/shared#/)).toHaveCount(0);

  // Someone else opens it, without signing in.
  const guest = await browser.newContext({ baseURL: appEnv.PUBLIC_BASE_URL, viewport: { width: 390, height: 844 } });
  const theirs = await guest.newPage();
  const problems: string[] = [];
  const asked: string[] = [];
  theirs.on('pageerror', e => problems.push(e.message));
  theirs.on('request', r => asked.push(r.url()));
  const code = plain.split('#')[1]!;
  await theirs.goto(plain);
  const shown = theirs.getByRole('region', { name: day });
  await expect(shown.getByText('Rice bowl, Iced tea')).toBeVisible();
  await expect(shown.getByText('640 kcal eaten')).toBeVisible();
  await expect(shown.getByText('7:00–7:45 AM')).toBeVisible();
  await expect(shown.getByText('Rowing, 5 x 500 m')).toBeVisible();
  await expect(theirs).toHaveURL(/\/shared$/);
  expect(asked.filter(u => u.split('#')[0]!.includes(code))).toEqual([]);
  await theirs.screenshot({ path: 'test-results/shared.png' });
  const given = await (await guest.request.get('/shared')).text();
  expect(given).toContain('Rice bowl');
  expect(given).not.toMatch(/Sample Kitchen|Acme|Office|assembly|Coach/i);

  // It opens nothing else, even when the code is sent where it doesn't belong.
  const cookies = await guest.cookies();
  expect(cookies.map(c => [c.name, c.path, c.httpOnly])).toEqual([['shared', '/shared', true]]);
  const everywhere = { Cookie: `shared=${cookies[0]!.value}`, Authorization: `Bearer ${code}` };
  for (const path of ['/', '/now', `/day/${day}`, `/day/${day}/view`, `/day/${day}/jobs`, `/day/${day}/still/1`]) {
    const refused = await guest.request.get(path, { headers: everywhere, maxRedirects: 0 });
    expect([path, refused.status(), refused.headers().location]).toEqual([path, 302, '/signin']);
  }
  expect((await guest.request.get(`/api/ingest/${day}`, { headers: everywhere })).status()).toBe(401);
  const change = { form: { intent: 'share', name: 'x', restaurants: 'true' }, headers: { ...everywhere, ...origin } };
  expect((await guest.request.post('/now', { ...change, maxRedirects: 0 })).headers().location).toBe('/signin');

  // The other link does show the name, and replaces the first in the same browser.
  await theirs.goto(named);
  await expect(shown.getByText('Sample Kitchen')).toBeVisible();

  // Turned off, it's over at once, also where it was already open.
  await page.reload();
  await expect(links.getByText(/^Last opened/)).toHaveCount(2);
  await links.scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/share-list.png', fullPage: true });
  await links.getByRole('button', { name: 'Turn off Partner' }).click();
  const sure = links.getByRole('group', { name: 'Turn off Partner?' });
  await sure.getByRole('button', { name: 'Cancel' }).click();
  await links.getByRole('button', { name: 'Turn off Partner' }).click();
  await page.screenshot({ path: 'test-results/share-off.png', fullPage: true });
  await sure.getByRole('button', { name: 'Turn off' }).click();
  await expect(links.getByText('Partner')).toHaveCount(0);
  await theirs.reload();
  const over = 'This link no longer works. Ask for a new one.';
  await expect(theirs.getByRole('alert')).toHaveText(over);
  await expect(shown).toHaveCount(0);
  await theirs.goto('about:blank');
  await theirs.goto(named);
  await expect(theirs.getByRole('alert')).toHaveText(over);
  await guest.clearCookies();
  await theirs.goto('/shared');
  await expect(theirs.getByRole('alert')).toContainText('This link is incomplete.');
  await theirs.screenshot({ path: 'test-results/shared-ended.png' });
  expect(problems).toEqual([]);
  await guest.close();
});
