/** Print a single-use link that adds a passkey: bun run setup-link */
import { config } from '../config.server.ts';
import { db } from '../db.server.ts';
import { createSecret } from '../secrets.ts';

// In the fragment, so the secret never reaches a server or proxy log.
console.log(`${config.publicBaseUrl}/setup#${createSecret(db, 'setup', 'setup link', 1)}`);
console.log('Works once, for 24 hours.');
