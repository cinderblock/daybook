import { latestDay } from '../../src/days.ts';
import { db } from '../../src/db.server.ts';

/** Up, and the database answers. */
export function loader() {
  latestDay(db);
  return new Response('ok');
}
