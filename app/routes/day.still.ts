import { requireOwner } from '../../src/auth.server.ts';
import { stills } from '../../src/stills.server.ts';
import type { Route } from './+types/day.still';

export async function loader({ request, params }: Route.LoaderArgs) {
  await requireOwner(request);
  const image = /^\d{1,15}$/.test(params.at) ? await stills.read(Number(params.at), Date.now()) : null;
  if (!image) throw new Response('No such picture', { status: 404 });
  return new Response(image, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
}
