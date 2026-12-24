# Google Calendar

**Goal:** calendar events help explain a day's gaps and time its nudges. Daybook only reads calendars.

## Decided by the owner

- Events show beside the timeline. Tapping a gap that an event covers fills in the event's title and times. The owner picks the job. Events never add hours by themselves.
- No quiet nudge during an event. One nudge asks when it ends.
- Several Google accounts, with individual calendars chosen inside each.
- Claude gets event titles and times when filling in a day from words. It never gets guests, descriptions, locations, or private events.
- Not wanted: writing days back to Google Calendar.

## Decided while building

- The server reads Google itself, with OAuth and the two narrowest read-only scopes, so it works while the publishing computer sleeps.
- `CalendarSource` in `src/calendar/types.ts` is the seam. Google is its one backend.
- It reads 30 days back to one day ahead, every 5 minutes. No webhooks.
- Left out: all-day events, events marked Free, declined ones, working locations, out of office, and birthdays.
- Sign-in with Google stays impossible: this isn't better-auth's account linking, which would add a second way in.
- Refresh tokens are encrypted with a key made from `AUTH_SECRET`, because database backups hold them.
- An event nudge follows the same rules as a quiet one: only at a workplace, and only with fresh reports.
- A private event's title is never copied into a note, because notes go to LibreHours and Claude.

## Steps

- [x] Source, storage, and reading
- [x] Timeline, answer sheet, nudges, and Claude
- [x] Connecting and choosing calendars, under Nudges on `/now`
- [x] Tests, README, `.env.example`
- [x] Push and deploy (`c881dac`), at the owner's word, before the copy review. Calendars stay hidden until the client is set.
- [ ] Copy review of the README and app text. The reviewer's quota resets on 2026-12-26.
- [x] Owner, one step at a time: make a Google Cloud project; enable the Calendar API; set up the consent screen as External; publish it; make a Web application client
- [x] Owner approves adding its two values to the deployment
- [ ] Connect each account and check a real day

## Watch out

- While the OAuth app's publishing status is "Testing", Google expires its refresh tokens after 7 days. It must be "In production".
- A Google Workspace admin may have to allow the app first.
- Google won't publish an app without a home page and a privacy policy link on its Branding page. The README's Calendars section serves as the policy.
