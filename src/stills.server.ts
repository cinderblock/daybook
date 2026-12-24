import { config } from './config.server.ts';
import { Stills } from './stills.ts';

/** Beside the database, and not in it. */
export const stills = new Stills(`${config.databasePath}-stills`);
