import { IdeaDuJour } from './captures/idea-du-jour.ts';
import { Captures } from './captures.ts';
import { config } from './config.server.ts';
import { db } from './db.server.ts';

/** Null when idea-du-jour isn't set up: the timeline just doesn't have any. */
export const captures: Captures | null = config.ideaDuJour
  ? new Captures(db, new IdeaDuJour(config.ideaDuJour.url, config.ideaDuJour.token), config.timezone, Date.now())
  : null;
