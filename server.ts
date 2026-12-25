/** The production server: built files from build/client, and everything else through React Router. */
import { resolve, sep } from 'node:path';

import { createRequestHandler } from 'react-router';

import { assistant } from './src/assistant.server.ts';
import { calendars } from './src/calendars.server.ts';
import { captures } from './src/captures.server.ts';
import { config } from './src/config.server.ts';
import { db } from './src/db.server.ts';
import { everyMinute } from './src/every-minute.ts';
import { startNudges } from './src/nudger.ts';
import { webPush } from './src/push.ts';
import { runAutoSort } from './src/sorting.ts';
import { stills } from './src/stills.server.ts';
import { timesheet } from './src/timesheet.server.ts';

const CLIENT = resolve('build/client');
// @ts-ignore Only there after a build.
const build = await import('./build/server/index.js');
const handle = createRequestHandler(build, 'production');

async function staticFile(pathname: string): Promise<Response | null> {
  const path = resolve(CLIENT, `.${decodeURIComponent(pathname)}`);
  if (!path.startsWith(CLIENT + sep)) return null;
  const file = Bun.file(path);
  if (!(await file.exists())) return null;
  // Built names carry a content hash; the rest must be checked each time.
  const cache = pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
  return new Response(file, { headers: { 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' } });
}

const server = Bun.serve({
  port: config.port,
  // Seconds. Bun's 10 would cut off a request that is waiting for Claude.
  idleTimeout: 120,
  async fetch(request) {
    const url = new URL(request.url);
    try {
      if (request.method === 'GET' || request.method === 'HEAD') {
        const file = await staticFile(url.pathname);
        if (file) return file;
      }
    } catch (error) {
      if (error instanceof URIError) return new Response('Bad path', { status: 400 });
      throw error;
    }
    // TLS ends at the proxy, so the address seen here isn't the one people use.
    const response = await handle(new Request(new URL(url.pathname + url.search, config.publicBaseUrl), request));
    // Someone's day and what happened there: never kept by a cache, framed or leaked in a referrer.
    if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('X-Content-Type-Options', 'nosniff');
    response.headers.set('X-Frame-Options', 'DENY');
    response.headers.set('Referrer-Policy', 'same-origin');
    return response;
  },
});
startNudges(db, webPush(db, config.publicBaseUrl), config.timezone);
everyMinute('Removing old stills', () => stills.removeOld(Date.now()));
if (calendars) {
  const reader = calendars;
  everyMinute('Reading calendars', () => reader.readDue(Date.now()));
}
if (captures) {
  const reader = captures;
  const read = () => reader.readDue(Date.now());
  read().catch(error => console.error('Reading captures failed:', error));
  everyMinute('Reading captures', read);
}
if (assistant) {
  const helper = assistant;
  everyMinute('Sorting activity', () => runAutoSort(db, helper, timesheet, Date.now(), config.timezone));
}
console.log(`Daybook on port ${server.port}, for ${config.publicBaseUrl}`);
