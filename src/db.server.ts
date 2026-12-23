import { config } from './config.server.ts';
import { type Db, openDb } from './db/index.ts';

// Vite reloads modules in development; keep one connection across reloads.
const held = globalThis as { __daybookDb?: Db };
export const db = (held.__daybookDb ??= openDb(config.databasePath));
