import { z } from 'zod';

import { requireOwner } from '../../src/auth.server.ts';
import { config } from '../../src/config.server.ts';
import { db } from '../../src/db.server.ts';
import { dropJot, markSorted, readJot, saveJot } from '../../src/jots.ts';
import { Refused } from '../../src/refused.ts';
import { isWorkDate } from '../../src/time.ts';
import { type FillResult, suggest } from '../suggest.server.ts';
import type { Route } from './+types/day.jot';

const Words = z.string().trim().min(1, 'Write what you did first.').max(2000);

export interface JotResult extends FillResult {
  did: 'save' | 'suggest' | 'sorted' | 'drop';
}

/** Words to sort later. Suggesting is its own request, so they're saved whatever becomes of it. */
export async function action({ request, params }: Route.ActionArgs): Promise<JotResult> {
  await requireOwner(request);
  if (!isWorkDate(params.date)) throw new Response('No such day', { status: 404 });
  const form = Object.fromEntries(await request.formData());
  const id = z.uuid().parse(form.id);
  const did = z.enum(['save', 'suggest', 'sorted', 'drop']).parse(form.intent);
  const now = Date.now();
  try {
    if (did === 'save') saveJot(db, { id, text: Words.parse(form.words) }, now, config.timezone);
    if (did === 'sorted') markSorted(db, params.date, [id], now);
    if (did === 'drop') dropJot(db, id);
    if (did !== 'suggest') return { did, error: null };
    const jot = readJot(db, id);
    if (!jot) throw new Refused('This note was already sorted.');
    return { did, ...(await suggest(jot.workDate, jot.text, jot.at.getTime())) };
  } catch (error) {
    if (error instanceof z.ZodError) return { did, error: error.issues[0]!.message };
    if (error instanceof Refused) return { did, error: error.message };
    throw error;
  }
}
