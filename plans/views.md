# Views: labels, workouts, and a share link

**Goal:** see only what matters right now. Looking at work shouldn't show food details, and talking with a trainer should show only food and workouts.

**Status:** labels, saved views, and adding workouts by hand are built. An automatic workout source and the share link wait for the owner.

## Decided by the owner

- Filter labels that can include or exclude.
- The trainer view is on the owner's own phone first. Later, a share link that shows a trainer only certain things.
- Workouts are recorded in Wodify, maybe LibreClub later, and in Apple Health when the owner remembers to start one.

## Views, as built

- `README.md`, "Showing less", describes them for the owner. `src/views.ts` holds the labels, the saved views, and what each leaves out.
- The three saved views are always on the bottom bar. “Filter” opens the chips above them. A row of chips that never goes away would take too much of a phone's screen.
- A view is `only` some labels or everything `except` some, which decides what a label added later does. Chips that end up matching a saved view become that view.
- The choice is a cookie, so each browser keeps its own.
- Calendar events, captures, and notes to sort could be about work or not, so they need both Work and Personal. Hiding one of the two is often about who else is looking.
- A filtered timeline is trimmed again, and the skipped time and sleep with it, so lengths don't tell what was hidden.
- “To-dos hidden” doesn't say how many or what, because a trainer may be reading it.
- Nudges link with `?nudge=`, which goes back to Everything when the view could hide what they ask about.
- There's no way to make your own saved view. Chips cover the rest until that's asked for.

## Workouts, as built

- What was done, and its start and end. It has its own color, and covers a gap. Recorded work and answers win over it.
- No `WorkoutSource` interface yet: a phone that sends workouts and a service that's read need different ones, so the first source decides. Joining sessions that overlap comes with it too.

## Workout sources

- **Apple Health** has no web API, so the phone has to send it.
  - Apple's guide lists “Apple Watch Workout” among the automations that can run by themselves, and has an “Allow Running When Locked” setting: https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios
  - Not verified: that the shortcut can read the workout's kind, start, and end, and that it can while the phone is locked. Only a try on an iPhone settles it.
- **Wodify** can't be read for one athlete. Checked in its docs on 2026-12-28:
  - Only the gym can make an API key, in Wodify Core: https://docs.wodify.com/docs/authentication.md
  - Class sign-ins come for every member at once, with nothing listed to pick one: https://docs.wodify.com/reference/get_clientsignins-1.md
  - The only performance results found are for leads: https://docs.wodify.com/reference/get_leadperformanceresults_bycomponent-1
- **LibreClub** is ours, so it could offer a `read` token as idea-du-jour does.
- **A visit to the gym** could stand in for a workout, since a sender already knows where someone was. It gives the time and not what was done. The owner hasn't answered this.

## Share link, proposed

Not started: it shows the owner's data to someone else, so the owner decides first.

- **What it shows:** meals and workouts, for the last 30 days. Food and workouts are the only labels a link can ever have. Its page reads just those two tables, so a mistake in a filter can't show anything else.
- **What it can't do:** change anything, or open any other page.
- **The link:** `/shared#` and a long random code. What's after `#` isn't sent when a page is requested, so it stays out of server logs and message previews. The page trades it for a cookie that works only there. Only the code's hash is kept, like the other tokens.
- **Ending it:** it stops by itself after 90 days, and at once when revoked. A list on `/now` shows each link's name, when it ends, and when it was last opened.
- **The risk that's left:** anyone the link is forwarded to can open it until it ends.
- Nothing in the deployment changes.

## Steps

- [x] Labels and saved views, with tests, README, and copy review
- [x] Workouts by hand
- [ ] Deploy both
- [ ] The first automatic workout source
- [ ] Share link

## Open questions

1. Is the share link's design right? Recommended: yes, as above.
2. Should a link show where a meal is from? A receipt's name is usually the restaurant, which says where someone was. Recommended: show items and calories, and leave out the name when there are items.
3. Which workout source first? Recommended: Apple Health, starting with a try of the automation on the owner's iPhone.

## Checks

The e2e suite also runs on Linux in shards: `playwright test --fully-parallel --shard=1/8`, each with its own `E2E_PORT`. There, “scrolling through days” fails its check that the bar fits a narrow phone, because the fallback font is wider.
