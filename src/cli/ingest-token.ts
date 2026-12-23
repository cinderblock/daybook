/** Print a token that may send evidence and nothing else: bun src/cli/ingest-token.ts NAME */
import { db } from '../db.server.ts';
import { createSecret } from '../secrets.ts';

const name = process.argv[2];
if (!name) throw new Error('Name the machine this token is for: bun src/cli/ingest-token.ts NAME');
console.log(createSecret(db, 'ingest', name, null));
