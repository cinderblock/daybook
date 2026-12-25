# One scroll of days

**Goal:** replace the page per day with one continuous scroll.

## Decided by the owner

- Time runs down, with earlier days above. It opens at the latest day.
- Each day has a sticky heading with its date, hours, gaps, and Send button. Sending stays per day.
- Hours and food stay with their day, folded into one line on a phone.
- One "what happened" box, reached from a bar pinned at the bottom, for the day being looked at.
- The arrows jump to the nearest day with a gap. `/day/DATE` still opens that day.

## Decided while building

- The box opens as a sheet from the pinned bar, like every other form here, so a phone's keyboard can't cover it.
- Each day loads and refreshes by itself (`/day/DATE/view`). A failed load leaves the other days alone.
- The feed refreshes when the app comes back into view, since it stays open far longer than a day page did.
- `overflow-anchor` is off, and `useScrollPosition` holds the place instead, so every browser behaves the same.
- The address changes with `history.replaceState`, so forms must name their day in `action`.
- The quiet ends of each day stay trimmed. To scale, a night would be over 1,000 px of nothing.
- Asked for by the owner afterwards: sleep and skipped time have their own backgrounds, and Daybook is "a bit of a sleep tracker". See `sleep.md`.

## Steps

- [x] Feed, sticky headings, bar, and gap jumps
- [x] Tests and README
- [x] Push and deploy (`a3fd088`)
- [ ] Owner tries it on an iPhone: a hard flick upward while days load is what headless Chromium can't show
- [ ] Copy review of the new words, along with the ones in `google-calendar.md`. The reviewer's quota resets on 2026-12-26.
