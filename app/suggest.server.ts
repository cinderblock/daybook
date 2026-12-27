import { assistant } from '../src/assistant.server.ts';
import { AssistantError } from '../src/assistant/types.ts';
import { config } from '../src/config.server.ts';
import { db } from '../src/db.server.ts';
import { type Proposal, proposeFill } from '../src/fill.ts';
import { timesheet } from '../src/timesheet.server.ts';
import { TimesheetError } from '../src/timesheet/types.ts';

export interface FillResult {
  error: string | null;
  proposal?: Proposal;
}

/** Turn words into blocks to choose from. `now` is when they were written. */
export async function suggest(workDate: string, words: string, now: number): Promise<FillResult> {
  if (!assistant) throw new Response('Not here', { status: 404 });
  try {
    const jobs = (await timesheet.jobs(workDate)).map(j => j.fullName);
    return { error: null, proposal: await proposeFill(db, assistant, { workDate, words, jobs }, now, config.timezone) };
  } catch (error) {
    if (error instanceof TimesheetError) console.error(error);
    else if (!(error instanceof AssistantError)) throw error;
    return { error: error.message };
  }
}
