import { config } from '../../src/config.server.ts';
import { db } from '../../src/db.server.ts';
import { MealsIn, publishMeals } from '../../src/meals.ts';
import { receive } from '../ingest.server.ts';
import type { Route } from './+types/api.ingest.meals';

/** PUT meals alone. Nothing else about the day changes. */
export const action = ({ request, params }: Route.ActionArgs) =>
  receive(request, params.date, MealsIn, ({ meals }) => ({
    url: `${config.publicBaseUrl}/day/${params.date}`,
    keptMeals: publishMeals(db, params.date, meals, config.timezone),
  }));
