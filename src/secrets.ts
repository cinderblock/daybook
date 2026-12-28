import { and, eq, gt, isNull, or } from 'drizzle-orm';

import { type Db, schema } from './db/index.ts';

const { secret } = schema;
type Kind = (typeof secret.$inferSelect)['kind'];
const PREFIX: Record<Kind, string> = { setup: 'bfs_', ingest: 'bfi_' };

export const hashOf = (value: string): string => new Bun.CryptoHasher('sha256').update(value).digest('hex');
const live = (kind: Kind, value: string) =>
  and(
    eq(secret.hash, hashOf(value)),
    eq(secret.kind, kind),
    or(isNull(secret.expiresAt), gt(secret.expiresAt, new Date())),
  );

/** Too long to guess, and safe in an address. */
export const newCode = (prefix: string): string =>
  prefix + Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');

/** Make a secret and return it. Only its hash is kept, so this is the one time it can be read. */
export function createSecret(db: Db, kind: Kind, name: string, days: number | null): string {
  const value = newCode(PREFIX[kind]);
  const now = Date.now();
  db.insert(secret)
    .values({
      hash: hashOf(value),
      kind,
      name,
      createdAt: new Date(now),
      expiresAt: days === null ? null : new Date(now + days * 86_400_000),
    })
    .run();
  return value;
}

export const isLiveSecret = (db: Db, kind: Kind, value: string): boolean =>
  db.select({ hash: secret.hash }).from(secret).where(live(kind, value)).get() !== undefined;

/** Use up a one-time secret. False if it was already used, expired or never existed. */
export const spendSecret = (db: Db, kind: Kind, value: string): boolean =>
  db.delete(secret).where(live(kind, value)).returning({ hash: secret.hash }).all().length === 1;
