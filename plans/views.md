# Views: labels, workouts, and a share link

**Goal:** see only what matters right now. Looking at work shouldn't show food details, and talking with a trainer should show only food and workouts.

**Status:** designed, not started. Waiting for the owner's go-ahead.

## Decided by the owner

- Filter labels that can include or exclude.
- The trainer view is on the owner's own phone first. Later, a share link that shows a trainer only certain things.
- Workouts are recorded in Wodify, maybe LibreClub later, and in Apple Health when the owner remembers to start one.

## Proposed

- A row of chips on the day page: Work, Food, Workouts, Sleep, Places, Personal. A tap shows or hides that label, and the choice stays while scrolling and after reloading.
- Saved views set the chips in one tap. Each shows either only its labels or everything except them. The difference matters when a label is added later: an "only" view leaves it out, and an "except" view shows it.
  - Everything: as today.
  - Work: everything except food, sleep, and workouts. Hours, gaps, and Send stay.
  - Trainer: only food and workouts. No jobs, places, gaps, or Send.
- When a filter hides something that needs an answer, such as a gap, the page says so.
- The filter is applied where the day is loaded (`app/day.server.ts`), not only in the page, so the share link uses the same code and hidden things are never sent.

## Workouts

A `WorkoutSource` interface with one real backend first, like `CalendarSource` and `CaptureSource`. Sources overlap: one session can be in both Wodify and Apple Health, so sessions that overlap in time are shown as one.

- **Apple Health** has no web API, so the phone has to send it: an export app, or a Shortcut that posts to Daybook. Not verified: whether a Shortcuts automation can run when a workout ends.
- **Wodify** API keys are made by the gym in Wodify Core, and may depend on the gym's plan. Its public docs show workout definitions. No endpoint for an athlete's own results was found.
- **LibreClub** is ours, so it could offer a `read` token as idea-du-jour does.
- With no source, a quick entry like the one for food.

## Share link

- Shows only the labels chosen when it's made, for a chosen range of days, and can't change anything.
- Long random link, kept as a hash like the other tokens, with an end date and a way to revoke it.
- Never on a link: jobs, hours, places, stills, notes, calendar events, and captures.

## Steps

- [ ] Labels and saved views, with tests, README, and copy review
- [ ] Workouts: quick entry, then the first source
- [ ] Share link

## Open questions

1. Which workout source first? Recommended: Apple Health, because it needs nothing from the gym. Quick entry covers workouts that weren't started on the watch.
2. Should a trainer's link show calories and items, or only meals? Recommended: both, since that's what a trainer asks about.
