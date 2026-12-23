import { z } from 'zod';

import { config } from '../../src/config.server.ts';
import { Evidence, publishDay } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { isLiveSecret } from '../../src/secrets.ts';
import { isWorkDate } from '../../src/time.ts';
import type { Route } from './+types/api.ingest';

const refuse = (status: number, error: string) => Response.json({ error }, { status });

/** PUT one day's evidence. The token can do this and nothing else, reading included. */
export async function action({ request, params }: Route.ActionArgs) {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!token || !isLiveSecret(db, 'ingest', token)) return refuse(401, 'That token is not valid here.');
  if (request.method !== 'PUT') return refuse(405, 'Use PUT.');
  if (!isWorkDate(params.date)) return refuse(404, 'The address must end in a date, YYYY-MM-DD.');
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return refuse(400, 'The body is not JSON.');
  }
  const evidence = Evidence.safeParse(body);
  if (!evidence.success) return refuse(400, z.prettifyError(evidence.error));
  try {
    publishDay(db, params.date, evidence.data, config.timezone);
  } catch (error) {
    if (error instanceof RangeError) return refuse(400, error.message);
    throw error;
  }
  return Response.json({ url: `${config.publicBaseUrl}/day/${params.date}` });
}
