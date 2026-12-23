import { z } from 'zod';

import { assistant } from '../../src/assistant.server.ts';
import { AssistantError } from '../../src/assistant/types.ts';
import { requireOwner } from '../../src/auth.server.ts';
import { config } from '../../src/config.server.ts';
import { db } from '../../src/db.server.ts';
import { type Proposal, addBlock, proposeFill } from '../../src/fill.ts';
import { Refused } from '../../src/refused.ts';
import { isWorkDate } from '../../src/time.ts';
import { timesheet } from '../../src/timesheet.server.ts';
import { TimesheetError } from '../../src/timesheet/types.ts';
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

export interface FillResult {
  error: string | null;
  proposal?: Proposal;
}

export async function action({ request, params }: Route.ActionArgs): Promise<FillResult> {
  await requireOwner(request);
  const { date } = params;
  if (!isWorkDate(date) || !assistant) throw new Response('Not here', { status: 404 });
  const form = Object.fromEntries(await request.formData());
  const now = Date.now();
  try {
    if (form.intent === 'add') {
      addBlock(db, date, Block.parse(form), now, config.timezone);
      return { error: null };
    }
    const words = Words.parse(form.words);
    const jobs = (await timesheet.jobs(date)).map(j => j.fullName);
    return {
      error: null,
      proposal: await proposeFill(db, assistant, { workDate: date, words, jobs }, now, config.timezone),
    };
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]!.message };
    if (error instanceof TimesheetError) console.error(error);
    else if (!(error instanceof Refused || error instanceof AssistantError)) throw error;
    return { error: error.message };
  }
}
