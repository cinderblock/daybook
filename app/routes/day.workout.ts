import { z } from 'zod';

import { requireOwner } from '../../src/auth.server.ts';
import { config } from '../../src/config.server.ts';
import { db } from '../../src/db.server.ts';
import { Refused } from '../../src/refused.ts';
import { isWorkDate } from '../../src/time.ts';
import { WorkoutForm, removeWorkout, saveWorkout } from '../../src/workouts.ts';
import type { Route } from './+types/day.workout';
import type { Result } from './day.tsx';

export async function action({ request, params }: Route.ActionArgs): Promise<Result> {
  await requireOwner(request);
  const { date } = params;
  if (!isWorkDate(date)) throw new Response('No such day', { status: 404 });
  const form = Object.fromEntries(await request.formData());
  try {
    if (form.intent === 'remove') removeWorkout(db, date, z.string().parse(form.id));
    else if (form.intent === 'save') saveWorkout(db, date, WorkoutForm.parse(form), Date.now(), config.timezone);
    else throw new Response('Unknown action', { status: 400 });
    return { error: null };
  } catch (error) {
    if (error instanceof z.ZodError) return { error: error.issues[0]!.message };
    if (error instanceof Refused) return { error: error.message };
    throw error;
  }
}
