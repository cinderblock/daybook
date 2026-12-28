import { z } from 'zod';

import { db } from '../src/db.server.ts';
import { isLiveSecret } from '../src/secrets.ts';
import { isWorkDate } from '../src/time.ts';

export const refuse = (status: number, error: string) => Response.json({ error }, { status });

/** Whether a request has a token that may send evidence. */
export function canSend(request: Request): boolean {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  return !!token && isLiveSecret(db, 'ingest', token);
}

/** Checks a PUT of JSON for one day, hands it to `take`, and answers with what that returns. */
export async function receive<T>(
  request: Request,
  date: string,
  schema: z.ZodType<T>,
  take: (body: T) => object | Promise<object>,
): Promise<Response> {
  if (!canSend(request)) return refuse(401, 'That token is not valid here.');
  if (request.method !== 'PUT') return refuse(405, 'Use PUT.');
  if (!isWorkDate(date)) return refuse(404, 'The address must have a date in it, YYYY-MM-DD.');
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    return refuse(400, 'The body is not JSON.');
  }
  const body = schema.safeParse(json);
  if (!body.success) return refuse(400, z.prettifyError(body.error));
  try {
    return Response.json(await take(body.data));
  } catch (error) {
    if (error instanceof RangeError) return refuse(400, error.message);
    throw error;
  }
}
