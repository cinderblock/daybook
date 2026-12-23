# Daybook

- **This repo is public.** The app handles one person's location and work, so nothing personal goes in it: no real
  days, client or job names, places, hostnames, or tokens, in code, fixtures, docs, or commit messages.
- Anything specific to one install is an environment variable (`src/config.server.ts`, `.env.example`). Deployment
  details live with the deployment, not here.
- Never send test hours to the real LibreHours. Tests use `src/testing/fake-librehours.ts`.
- Daybook only adds drafts. It never submits a day or changes a line that's already in LibreHours.
- No location, food, or personal activity goes to LibreHours: only job, hours, and note.
- `public/sw.js` must not cache pages, for the same reason.
- After changing `src/db/schema.ts`, run `bun run db:generate` and commit the migration.
