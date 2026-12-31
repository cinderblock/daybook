# Daybook

A private, single-person app for the time that went unrecorded. It shows your days in one long scroll, as a vertical
line of what was recorded next to a line of where it happened, and highlights the gaps. Say what a gap was, then send
the hours to [LibreHours](https://github.com/cinderblock/LibreHours) as drafts. LibreHours stays the system of record:
submitting, approvals, and accounting happen there.

## Scrolling through days

It opens at the latest day, and earlier days load as you scroll up. Unrecorded time at the start and end of a day is
trimmed, and a striped band shows how much was skipped. The heading of the day in view stays at the top, with its hours,
gaps, and Send button. The URL updates as you scroll, so reloading opens the same day. The arrows at the bottom jump to
the next earlier or later day with a gap.

## Showing less

Each thing on a day has a label: Work, Food, Workouts, Sleep, Places, or Personal. The buttons at the bottom switch
between views, and “Filter” shows or hides one label at a time.

- **Everything**: all labels.
- **Work**: all but food, workouts, and sleep.
- **Trainer**: only food and workouts.

What's hidden isn't sent to the browser. Calendar events, captures, and notes to sort could be about work or not, so they
appear only when both Work and Personal are shown. When a gap, a note, or hours to send are hidden, the day says so. Each browser
remembers its own view, and opening a nudge goes back to Everything if the current view could hide it.

## How a day gets here

A computer sends each day's evidence, already judged, with its own token:

    PUT /api/ingest/2026-01-13    Authorization: Bearer bfi_…

`Evidence` in `src/days.ts` is the format. Sending a day again replaces its evidence and keeps answers and hand edits. A
day runs from 6 AM to 6 AM.

When work was also recorded during something you filled in, the timeline says so. A few prompts from a phone can look like
an hour at the computer, so Daybook flags the overlap and leaves the hours to you. Under 10 minutes isn't flagged.

The answer to that request lists the gaps left. To help you remember what one was, the computer can add camera stills to
it, each at the time it was taken, in milliseconds:

    PUT /api/ingest/2026-01-13/stills/1768338000000    Content-Type: image/jpeg

They show when you tap the gap. Other people may be in them, so only you can open them, they're never sent to Claude, and
they're deleted after four days. They're files in a folder named after the database with `-stills` added, so a backup of
the database doesn't keep them. Leave that folder out of other backups.

The token can also read what the computer needs before it sends a day: the notes still to sort (see Nudges), the IDs of
notes already sorted, and the time already filled in. The token can read only those, the gaps, the lines it sends to
LibreHours, which of its meals you changed or removed, and the time, name, and key of any meal that matched a new one.

    GET /api/ingest/2026-01-13    {"unsorted": [{"id", "at", "text"}], "sorted": ["id"],
                                   "filled": [{"start", "end", "job", "hours", "note"}]}

In the `PUT`, turn each note into spans and lines, skip time that's already filled in, and list its `id` in `sorted` so it
leaves the timeline.

Notes written elsewhere can come with the day in `notes`, each with a UUID (`id`), a time (`at`), and `text`. They show on
the timeline to be sorted like notes written in Daybook and hold off the nudge after 45 quiet minutes. Resending an `id` is
ignored: it never changes or duplicates the note, and one that's sorted stays sorted.

A day still under way can be sent every few minutes with `coveredTo`, the time up to which it's complete. Then Daybook
can nudge.

## Sending hours to LibreHours

Daybook sends a day's hours to LibreHours as drafts. Tap Send, or let the computer do it when the day is finished:

    POST /api/ingest/2026-01-13/send  ->  {"url", "lines": [{"job", "hours", "note", "was", "problem"}]}

The answer lists each line that was added, changed, or skipped. `was` is the hours sent before, or `null` for a new line.
`problem` says why a line wasn't sent.

After that, anything you fill in or edit on that day goes to LibreHours by itself. The computer sends its own later
changes with another `/send`. Daybook corrects only its own drafts. If you changed, submitted, or removed a line in
LibreHours, Daybook leaves it alone and says so on the day.

## Nudges

Use `/now` to say what you're doing or about to do. Under “Just finished”, write what you already did in your own words,
even when it covers several jobs. It's saved as a note on the timeline, without adding hours, until it's sorted: with
Claude's suggestions, by hand, or by the computer that sends your days.

Or add one job at a time. Pick how long it took, or when it started, such as when you arrived. To add several, start with
the latest: each one you save moves the end back to where that one started.

With notifications turned on there, Daybook asks once after 45 quiet minutes at a workplace, and when something planned
is up. It stays quiet when reports are more than 20 minutes old. A calendar event holds off the first kind. When one
ends and leaves a gap at a workplace, Daybook asks once what it was for. While finished days have hours to send, you get
one nudge a day, from 10 AM. Tapping it opens the oldest. Days still under way or not yet reviewed don't count. On an
iPhone this needs Daybook on the Home Screen. The push keys are made on first use and kept in the database.

## Sleep

Each day starts with the night before it. When something was recorded on both sides, Daybook guesses sleep from the long
quiet stretch overnight. Tap the guess to confirm or adjust the times, then save. Unsaved guesses stay faint and don't
count toward the 7-day average. Sleep isn't sent to LibreHours or Claude.

If something measures your sleep, send each night to the day you woke up, with the same token as for days:

    PUT /api/ingest/2026-01-13/night
    {"start": "2026-01-12T23:00:00-08:00", "end": "2026-01-13T06:30:00-08:00", "detail": "Woke up twice"}

`detail` is an optional short line shown under the times. A measured night replaces the guess and counts toward the 7-day
average automatically. Sending a night again updates the measurement, but times you saved yourself always win.

## Food

Each day keeps what you ate, with calories, under “Hours, food, and workouts”. What you eat most is one tap. A publisher can send
`meals` from receipts with the day, each with a unique `key`. Sending the same `key` again updates that meal, unless you
changed or removed it in Daybook: then it stays as you left it, and the answer lists its key in `keptMeals`. Leaving a
meal out doesn't remove it. Food never goes to LibreHours.

Daybook skips a meal with a new `key` if that day already has a meal within an hour of it or with the same name
(ignoring case). Removed meals don't count. The answer lists its key in `duplicateMeals` with the meal it matched. If they
really are two meals, send it with `"separate": true`. Meals in the same request never match each other.

A publisher can also send meals alone, with the same rules. The rest of the day stays as it is, and a day that isn't in
Daybook yet is added, with a warning that it only has meals. `calories` and `items` are optional:

    PUT /api/ingest/2026-01-13/meals    {"meals": [{"key", "at", "name", "calories", "items": [{"name", "calories"}]}]}

## Workouts

Add what you did and when under “Hours, food, and workouts”. Your usual workouts are offered with their last times, to
check and save. Workouts appear on the timeline, and the time they cover at a workplace isn't a gap. Workouts aren't sent to
LibreHours or Claude.

## Share links

Under “Share links” on `/now`, make a link that shows someone, such as a trainer, a rolling 30 days of your food and
workouts. They don't sign in, and can't change anything or open anything else. A link works for 90 days, or until you
turn it off, and the list says when each was last opened. Anyone it's forwarded to can open it too.

You choose whether a link shows restaurant names (off by default), which can say where you were. If not, a meal shows
its items, or just “Meal” when a receipt has none. What you typed for a meal without items still shows, and so does
everything you typed for a workout.

The link's code comes after a `#`, so it stays out of server logs and message previews. Daybook keeps only its hash, so
a link can be copied only when it's made.

## Calendars (optional)

With a Google client set, `/now` connects Google accounts, and you choose which of their calendars to read. Events show
on the timeline. Tap one, or the gap it's in, and its times and title are filled in for you to change or save. Events
never add hours by themselves. A private event's title stays in Daybook: it isn't put in notes, which go to LibreHours,
or in nudges, and it isn't sent to Claude.

Daybook can't change a calendar. Every five minutes it reads titles, times, and whether an event is private, from 30 days
back to a day ahead. It skips all-day events, ones marked Free, and ones you declined. It doesn't ask Google for guests,
places, or descriptions.

To make the client, in the [Google Cloud console](https://console.cloud.google.com/):

1. Make a project, and enable the Google Calendar API in it.
2. Set up the Google Auth Platform with an External audience, then publish the app. Left in Testing, it's locked out
   every seven days. An app only you use doesn't need to be verified: Google shows a warning you can click past.
3. Make an OAuth client of type Web application, with the redirect URI `<PUBLIC_BASE_URL>/calendar/callback`.

Its ID and secret are `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. A Google Workspace may need its admin to allow the
app. The keys to connected accounts are encrypted with `AUTH_SECRET`, so changing that means connecting them again.

## Captures (optional)

With `IDEA_DU_JOUR_URL` and `IDEA_DU_JOUR_TOKEN` set, [idea-du-jour](https://github.com/cinderblock/idea-du-jour)
captures appear on the timeline when they were made, which can remind you what happened during a gap. Tap one to open it
in idea-du-jour. Make a `read` token on idea-du-jour's setup page: it can't change anything.

Every 5 minutes, Daybook reads the last 30 days and keeps each capture's time, kind, and first few words. Captures
never add hours, and they aren't sent to LibreHours or Claude.

## Claude (optional)

With `ANTHROPIC_API_KEY` set, “What happened?” takes plain words about the day you're looking at, such as "lunch till
1:30, then fixed the printer", and proposes blocks of time. So does “Just finished” on `/now`. No hours are added until you
add a block. Claude is sent the words, the date and time, your job names, and that day's timeline: times, activity names,
jobs, place names, notes you've filled in, and the titles and times of calendar events, except private ones. It never
sees coordinates.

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
headless Chromium, with stand-ins for LibreHours, Claude, Google, and idea-du-jour).

## Where things are

- `app/components/Feed.tsx`: the scroll of days: loading them, and holding your place. `Day.tsx` is one of them.
- `src/timeline.ts`: turns spans into the two lines, the gaps, and the labels. Pure.
- `src/days.ts`: publishing, answering, editing, and sending a day.
- `src/nudge.ts`: when to nudge. Pure. `src/nudger.ts` checks every minute, and `src/push.ts` delivers.
- `src/checkin.ts`: saying what you're doing now.
- `src/assistant/`: the `Assistant` interface and its one backend, Claude.
- `src/calendar/`: the `CalendarSource` interface and its one backend, Google Calendar.
- `src/calendars.ts`: connecting accounts, and keeping a copy of their events.
- `src/captures/`: the `CaptureSource` interface and its one backend, idea-du-jour. `src/captures.ts` keeps the copy.
- `src/jots.ts`: notes still to be sorted into jobs.
- `src/fill.ts`: turning words into blocks of time.
- `src/meals.ts`: food.
- `src/workouts.ts`: workouts.
- `src/shares.ts`: share links, and all that one shows. `app/routes/shared.tsx` is the page they open.
- `src/views.ts`: the labels, the saved views, and what each leaves out. Pure. `app/view.server.ts` remembers the choice.
- `src/sleep.ts`: the night before each day: guessing it, saving it, and what's skipped around it.
- `src/stills.ts`: camera stills, and forgetting them.
- `src/sorting.ts`: which job live activity is probably for.
- `src/timesheet/`: the `Timesheet` interface and its one backend, LibreHours' agent API.
- `src/auth.server.ts`: passkeys only. A new one needs a live setup link or a session.

Passkeys belong to the hostname in `PUBLIC_BASE_URL`. Changing it means adding them again.

## License

MIT
