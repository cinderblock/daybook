# Daybook

- **This repo is public.** The app handles one person's location and work, so nothing personal goes in it: no real
  days, client or job names, places, hostnames, or tokens, in code, fixtures, docs, or commit messages.
- Anything specific to one install is an environment variable (`src/config.server.ts`, `.env.example`). Deployment
  details live with the deployment, not here.
- Never send test hours to the real LibreHours. Tests use `src/testing/fake-librehours.ts`.
- Daybook adds drafts, and corrects only drafts it added that are still just as it left them. It never submits a day, and never
  changes any other line in LibreHours.
- No location, food, or personal activity goes to LibreHours: only job, hours, and note.
- `public/sw.js` must not cache pages, for the same reason.
- Push to `master` without asking once every check in the README passes. A push is a release: it publishes an image that
  gets deployed by itself. Changes to the deployment still need the owner's yes.
- After changing `src/db/schema.ts`, run `bun run db:generate` and commit the migration.
