# Daybook

A private, single-person app for the time that went unrecorded. It shows a day as one vertical line of what was
recorded, next to a line of where it happened, and highlights the gaps. Say what a gap was, then send the hours to
[LibreHours](https://github.com/cinderblock/LibreHours) as drafts. LibreHours stays the system of record: submitting, approvals, and accounting happen there.

## How a day gets here

A computer sends each day's evidence, already judged, with a token that can only send:

    PUT /api/ingest/2026-01-13    Authorization: Bearer bfi_…

`Evidence` in `src/days.ts` is the format. Sending a day again replaces its evidence and keeps answers, hand edits, and
lines already sent. A day runs from 6 AM to 6 AM.

When work was also recorded during something you filled in, the timeline says so. A few prompts from a phone can look like
an hour at the computer, so Daybook flags the overlap and leaves the hours to you. Under 10 minutes isn't flagged.

The answer to that request lists the gaps left. To help you remember what one was, the computer can add camera stills to
it, each at the time it was taken, in milliseconds:

    PUT /api/ingest/2026-01-13/stills/1768338000000    Content-Type: image/jpeg

They show when you tap the gap. Other people may be in them, so only you can open them, they're never sent to Claude, and
they're deleted after four days. They're files in a folder named after the database with `-stills` added, so a backup of
the database doesn't keep them. Leave that folder out of other backups.

A day still under way can be sent every few minutes with `coveredTo`, the time up to which it's complete. Then Daybook
can nudge.

## Nudges

`/now` says what you're doing, or what you'll be doing for the next while. With notifications turned on there, Daybook
asks once after 45 quiet minutes at a workplace, and when something planned is up. It stays quiet when reports are more
than 20 minutes old. On an iPhone this needs Daybook on the Home Screen. The push keys are made on first use and kept in
the database.

## Food

The day page keeps what you ate, with calories. What you eat most is one tap. A publisher can send `meals` from receipts
with the day, each with a `key`: it arrives once, and one you remove stays removed. Food never goes to LibreHours.

## Claude (optional)

With `ANTHROPIC_API_KEY` set, a box on the day page and `/now` takes plain words, such as "lunch till 1:30, then fixed
the printer", and proposes blocks of time. Nothing is saved until you add a block. Claude is sent the words, the date and
time, your job names, and that day's timeline: times, activity names, jobs, place names, and notes you've filled in. It
never sees coordinates.

It also estimates calories from words, a photo, or both, and is sent only those. The browser redraws the photo smaller
first, which drops where it was taken, and Daybook doesn't keep it.

While a day is under way, it can sort activity into jobs, so the timeline and nudges name them. This never adds hours. It
happens when you tap the button, or by itself if you switch that on: at most every 30 minutes, and only when something
new has run for 10 minutes. Claude is sent the names of unsorted activity, how long each took, your job names, and up to
200 examples of how activity was sorted in the last two weeks.

Without a key these are hidden, and everything else works. Anthropic keeps what it's sent for 30 days.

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
headless Chromium, with stand-ins for LibreHours and Claude).

## Where things are

- `src/timeline.ts`: turns spans into the two lines, the gaps, and the labels. Pure.
- `src/days.ts`: publishing, answering, editing, and sending a day.
- `src/nudge.ts`: when to nudge. Pure. `src/nudger.ts` checks every minute, and `src/push.ts` delivers.
- `src/checkin.ts`: saying what you're doing now.
- `src/assistant/`: the `Assistant` interface and its one backend, Claude.
- `src/fill.ts`: turning words into blocks of time.
- `src/meals.ts`: food.
- `src/stills.ts`: camera stills, and forgetting them.
- `src/sorting.ts`: which job live activity is probably for.
- `src/timesheet/`: the `Timesheet` interface and its one backend, LibreHours' agent API.
- `src/auth.server.ts`: passkeys only. A new one needs a live setup link or a session.

Passkeys belong to the hostname in `PUBLIC_BASE_URL`. Changing it means adding them again.

## License

MIT
