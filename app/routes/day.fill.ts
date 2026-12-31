import { z } from 'zod';

import { requireOwner } from '../../src/auth.server.ts';
import { config } from '../../src/config.server.ts';
import { sendChanges } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';
import { addBlock } from '../../src/fill.ts';
import { Refused } from '../../src/refused.ts';
import { isWorkDate } from '../../src/time.ts';
import { timesheet } from '../../src/timesheet.server.ts';
import { type FillResult, suggest } from '../suggest.server.ts';
import type { Route } from './+types/day.fill';

const Words = z.string().trim().min(1, 'Say what happened first.').max(2000);
const Block = z.object({
  start: z.coerce.number().int(),
  end: z.coerce.number().int(),
  /** Empty: not work. */
  job: z
    .string()
    .max(300)
    .transform(j => j || null),
  note: z.string().trim().max(500),
});

export async function action({ request, params }: Route.ActionArgs): Promise<FillResult> {
  await requireOwner(request);
  const { date } = params;
  if (!isWorkDate(date)) throw new Response('Not here', { status: 404 });
  const form = Object.fromEntries(await request.formData());
  const now = Date.now();
  try {
    if (form.intent === 'add') {
      addBlock(db, date, Block.parse(form), now, config.timezone);
      await sendChanges(db, timesheet, date);
      return { error: null };
    }
    return await suggest(date, Words.parse(form.words), now);
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]!.message };
    if (error instanceof Refused) return { error: error.message };
    throw error;
  }
}
