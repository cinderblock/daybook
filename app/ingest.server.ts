import { db } from '../src/db.server.ts';
import { isLiveSecret } from '../src/secrets.ts';

export const refuse = (status: number, error: string) => Response.json({ error }, { status });

/** Whether a request has a token that may send evidence. */
export function canSend(request: Request): boolean {
  const token = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  return !!token && isLiveSecret(db, 'ingest', token);
}
