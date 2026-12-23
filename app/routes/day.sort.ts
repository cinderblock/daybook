import { z } from 'zod';

import { assistant } from '../../src/assistant.server.ts';
import { AssistantError } from '../../src/assistant/types.ts';
import { requireOwner } from '../../src/auth.server.ts';
import { db } from '../../src/db.server.ts';
import { SortForm, setSorting, setSortsByItself, sortActivity } from '../../src/sorting.ts';
import { isWorkDate } from '../../src/time.ts';
import { timesheet } from '../../src/timesheet.server.ts';
import { TimesheetError } from '../../src/timesheet/types.ts';
import type { Route } from './+types/day.sort';

export interface SortResult {
  error: string | null;
}

export async function action({ request, params }: Route.ActionArgs): Promise<SortResult> {
  await requireOwner(request);
  const { date } = params;
  if (!isWorkDate(date) || !assistant) throw new Response('Not here', { status: 404 });
  const form = Object.fromEntries(await request.formData());
  try {
    switch (form.intent) {
      case 'sort':
        await sortActivity(db, assistant, timesheet, date);
        break;
      case 'set':
        setSorting(db, date, SortForm.parse(form));
        break;
      case 'auto':
        setSortsByItself(db, form.on === 'true');
        break;
      default:
        throw new Response('Unknown action', { status: 400 });
    }
    return { error: null };
  } catch (error) {
    if (error instanceof z.ZodError) return { error: z.prettifyError(error) };
    if (error instanceof TimesheetError) console.error(error);
    else if (!(error instanceof AssistantError)) throw error;
    return { error: error.message };
  }
}
