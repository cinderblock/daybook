import { z } from 'zod';

import { assistant } from '../../src/assistant.server.ts';
import { AssistantError, type MealReply } from '../../src/assistant/types.ts';
import { requireOwner } from '../../src/auth.server.ts';
import { config } from '../../src/config.server.ts';
import { db } from '../../src/db.server.ts';
import { MealForm, removeMeal, saveMeal } from '../../src/meals.ts';
import { Refused } from '../../src/refused.ts';
import { isWorkDate } from '../../src/time.ts';
import type { Route } from './+types/day.food';

/** The browser shrinks photos far below this. */
const MAX_PHOTO = 4 * 1024 * 1024;
const Estimate = z
  .object({
    words: z.string().trim().max(1000),
    photo: z.instanceof(File).refine(f => f.type === 'image/jpeg' && f.size <= MAX_PHOTO, "That photo can't be read."),
  })
  .partial({ photo: true })
  .refine(e => e.words || e.photo, 'Say what it was, or add a photo.');

export interface FoodResult {
  error: string | null;
  estimate?: MealReply;
}

export async function action({ request, params }: Route.ActionArgs): Promise<FoodResult> {
  await requireOwner(request);
  const { date } = params;
  if (!isWorkDate(date)) throw new Response('No such day', { status: 404 });
  const form = Object.fromEntries(await request.formData());
  try {
    switch (form.intent) {
      case 'save':
        saveMeal(db, date, MealForm.parse(JSON.parse(z.string().parse(form.meal))), config.timezone);
        return { error: null };
      case 'remove':
        removeMeal(db, date, z.string().parse(form.id));
        return { error: null };
      case 'estimate': {
        if (!assistant) throw new Response('Not here', { status: 404 });
        const { words, photo } = Estimate.parse(form);
        // Used for this one question, and never stored here.
        const base64 = photo ? Buffer.from(await photo.arrayBuffer()).toString('base64') : null;
        return { error: null, estimate: await assistant.meal({ words, photo: base64 }) };
      }
      default:
        throw new Response('Unknown action', { status: 400 });
    }
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]!.message };
    if (error instanceof Refused || error instanceof AssistantError) return { error: error.message };
    throw error;
  }
}
