import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

import { type BunSQLiteDatabase, drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

import * as schema from './schema.ts';

export type Db = BunSQLiteDatabase<typeof schema>;
export { schema };

export const OWNER_ID = 'owner';

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(resolve(path)), { recursive: true });
  const sqlite = new Database(path, { create: true });
  sqlite.run('PRAGMA journal_mode = WAL');
  sqlite.run('PRAGMA foreign_keys = ON');
  sqlite.run('PRAGMA busy_timeout = 5000');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: resolve('drizzle') });
  // One person uses this. Their row exists from the start; a setup link gives it a passkey.
  const now = new Date();
  db.insert(schema.user)
    .values({ id: OWNER_ID, name: 'Owner', email: 'owner@daybook.invalid', createdAt: now, updatedAt: now })
    .onConflictDoNothing()
    .run();
  return db;
}
