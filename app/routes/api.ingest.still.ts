import { config } from '../../src/config.server.ts';
import { stills } from '../../src/stills.server.ts';
import { MAX_STILL } from '../../src/stills.ts';
import { workDateOf } from '../../src/time.ts';
import { canSend, refuse } from '../ingest.server.ts';
import type { Route } from './+types/api.ingest.still';

/** PUT one JPEG, taken at `at` (milliseconds), with the same token that sends days. */
export async function action({ request, params }: Route.ActionArgs) {
  if (!canSend(request)) return refuse(401, 'That token is not valid here.');
  if (request.method !== 'PUT') return refuse(405, 'Use PUT.');
  const at = Number(params.at);
  if (!/^\d{1,15}$/.test(params.at) || workDateOf(at, config.timezone) !== params.date) {
    return refuse(404, 'The address must end in a time in milliseconds, in that work day.');
  }
  if (Number(request.headers.get('content-length')) > MAX_STILL) return refuse(413, 'That is over 1 MB.');
  const problem = await stills.save(at, new Uint8Array(await request.arrayBuffer()), Date.now());
  return problem ? refuse(400, problem) : new Response(null, { status: 204 });
}
