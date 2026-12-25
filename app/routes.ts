import { type RouteConfig, index, route } from '@react-router/dev/routes';

export default [
  index('routes/home.tsx'),
  route('now', 'routes/now.tsx'),
  route('day/:date', 'routes/day.tsx'),
  route('day/:date/view', 'routes/day.view.ts'),
  route('day/:date/gap', 'routes/day.gap.ts'),
  route('day/:date/jobs', 'routes/day.jobs.ts'),
  route('day/:date/fill', 'routes/day.fill.ts'),
  route('day/:date/food', 'routes/day.food.ts'),
  route('day/:date/sleep', 'routes/day.sleep.ts'),
  route('day/:date/sort', 'routes/day.sort.ts'),
  route('day/:date/still/:at', 'routes/day.still.ts'),
  route('calendar/connect', 'routes/calendar.connect.ts'),
  route('calendar/callback', 'routes/calendar.callback.ts'),
  route('signin', 'routes/signin.tsx'),
  route('setup', 'routes/setup.tsx'),
  route('api/auth/*', 'routes/api.auth.ts'),
  route('api/ingest/:date', 'routes/api.ingest.ts'),
  route('api/ingest/:date/stills/:at', 'routes/api.ingest.still.ts'),
  route('health', 'routes/health.ts'),
  route('manifest.webmanifest', 'routes/manifest.ts'),
] satisfies RouteConfig;
