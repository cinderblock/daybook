# Daybook

A private, single-person app for the time that went unrecorded. It shows a day as one vertical line of what was
recorded, next to a line of where it happened, and highlights the gaps. Say what a gap was, then send the hours to
[LibreHours](https://github.com/cinderblock/LibreHours) as drafts. LibreHours stays the system of record: submitting, approvals, and accounting happen there.

## How a day gets here

A computer sends each day's evidence, already judged, with a token that can do nothing else:

    PUT /api/ingest/2026-01-13    Authorization: Bearer bfi_…

`Evidence` in `src/days.ts` is the format. Sending a day again replaces its evidence and keeps answers, hand edits, and
lines already sent. A day runs from 6 AM to 6 AM.

## Run it

    cp .env.example .env     # then fill in the empty values
    bun install
    bun run dev              # http://localhost:4180
    bun run setup-link       # single-use link that adds a passkey
    bun src/cli/ingest-token.ts NAME

## Host it

The image is built from `Dockerfile` and keeps its database in `/data`. Give it the variables in `.env.example`, and put
it behind a proxy that serves `PUBLIC_BASE_URL` over HTTPS. Then make the first passkey link and a token for the computer
that sends evidence:

    docker exec daybook bun src/cli/setup-link.ts
    docker exec daybook bun src/cli/ingest-token.ts NAME

## Checks

Run `bun run typecheck`, `bun run test`, `bun run format:check`, and `bun run test:e2e` (the production build in
headless Chromium, with a stand-in LibreHours).

## Where things are

- `src/timeline.ts`: turns spans into the two lines, the gaps, and the labels. Pure.
- `src/days.ts`: publishing, answering, editing, and sending a day.
- `src/timesheet/`: the `Timesheet` interface and its one backend, LibreHours' agent API.
- `src/auth.server.ts`: passkeys only. A new one needs a live setup link or a session.

Passkeys belong to the hostname in `PUBLIC_BASE_URL`. Changing it means adding them again.

## License

MIT
