import { config } from '../../src/config.server.ts';
import { db } from '../../src/db.server.ts';
import { NightIn, receiveNight } from '../../src/sleep.ts';
import { receive } from '../ingest.server.ts';
import type { Route } from './+types/api.ingest.night';

/** PUT the measured night a day began with. Nothing else about the day changes, and it can arrive before the day does. */
export const action = ({ request, params }: Route.ActionArgs) =>
  receive(request, params.date, NightIn, night => {
    receiveNight(db, params.date, night, Date.now(), config.timezone);
    return { url: `${config.publicBaseUrl}/day/${params.date}` };
  });
