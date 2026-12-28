# Views: labels, workouts, and a share link

**Goal:** see only what matters right now. Looking at work shouldn't show food details, and talking with a trainer should show only food and workouts.

**Status:** labels, saved views, workouts by hand, and the share link are built. Automatic workouts wait for a test on the owner's iPhone.

## Decided by the owner

- Filter labels that can include or exclude.
- The trainer view is on the owner's own phone first. Later, a share link that shows a trainer only certain things.
- The share link's design, as below, on 2026-12-28. Whether it shows restaurant names is a choice on each link.
- Apple Health is the first automatic source to try. Agreed on 2026-12-28.
- A visit to the gym counts as a workout when nothing else recorded one. Agreed on 2026-12-28, to be built once the iPhone test below says what the Shortcut can do.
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

- **Apple Health** has no web API, so the phone has to send it, with a Shortcut that runs when a workout ends. Read on 2026-12-28, with nothing tried on a phone yet:
  - Apple lists “Apple Watch Workout” among the automations that can run by themselves, and has an “Allow Running When Locked” setting: https://support.apple.com/guide/shortcuts/add-automations-apdfbdbd7123/ios
  - iOS 27.2 adds the Fitness app to that automation: https://support.apple.com/en-us/149045
  - No page found says what the automation passes to the Shortcut.
  - People disagree on whether Apple's own Shortcuts can read a workout. One says there is no “Find Workouts” action (https://github.com/mrlopez8616-afk/Resonance/pull/69), and another's steps use one, untried (https://github.com/tm2525/adhd/pull/12). The free Actions app has “Find Workout”: https://sindresorhus.com/actions
  - Health data can't be read from 10 minutes after the phone locks until it's unlocked: https://support.apple.com/en-ca/guide/security/sec88be9900f/web. So a Shortcut that has to look the workout up may fail when a workout ends with the phone locked, and sending it at the next unlock or once a day would be the way around that.
  - The Shortcuts app in macOS 12 can log or start a workout, and has no action that finds one.
  - **The test on the owner's iPhone** shows what the automation passes, and whether it runs after more than 10 minutes locked. Its Shortcut is generated and signed on the owner's Mac, as idea-du-jour's is, and was put in their iCloud Drive on 2026-12-28. It shows two notifications: the time and the input, then the input's type and name. The automation has to be added on the phone. If the input is empty or useless, the next try is “Find Workout” from the Actions app.
- **Wodify** can't be read for one athlete. Checked in its docs on 2026-12-28:
  - Only the gym can make an API key, in Wodify Core: https://docs.wodify.com/docs/authentication.md
  - Class sign-ins come for every member at once, with nothing listed to pick one: https://docs.wodify.com/reference/get_clientsignins-1.md
  - The only performance results found are for leads: https://docs.wodify.com/reference/get_leadperformanceresults_bycomponent-1
- **LibreClub** is ours, so it could offer a `read` token as idea-du-jour does.
- **A visit to the gym** can stand in for a workout, since a sender already knows where someone was. It gives the time and not what was done. A place needs a way to be marked as a gym, as `workplace` does for work.

## Share link, as built

- `README.md`, "Share links", describes it for the owner. `src/shares.ts` has the links and what they show.
- **What it shows:** meals and workouts, for the last 30 days. It reads just those two tables, and not through the views' filter, so a mistake there can't show anything else. The page gets words, not moments, ids, or the time zone.
- **The link:** `/shared#` and a long random code. What's after `#` isn't sent when a page is requested, so it stays out of server logs and message previews. The page trades it at `/shared/open` for a cookie that browsers send only to `/shared`, then loads again without the code in the address. The cookie holds the code, which is checked every time, so turning a link off ends it at once.
- **Restaurant names** are off unless chosen. Then a meal's name is left out when it has items, or when any receipt had that name: a usual meal copied from a receipt has nothing else to say so. Words typed by hand can still name a place.
- **The risk that's left:** anyone the link is forwarded to can open it until it ends.
- The page isn't the installed app: no manifest or service worker, which would only lead to the sign-in page.

## Steps

- [x] Labels and saved views, with tests, README, and copy review
- [x] Workouts by hand
- [x] Deploy both: live since 2026-12-28, by Renovate
- [x] Share link, with tests, README, and copy review
- [ ] Deploy the share link
- [ ] Test the Shortcut on the owner's iPhone
- [ ] Apple Health as the first automatic workout source
- [ ] A gym visit counts as a workout when nothing else recorded one

## Checks

The e2e suite also runs on Linux in shards: `playwright test --fully-parallel --shard=1/8`, each with its own `E2E_PORT`. There, “scrolling through days” fails its check that the bar fits a narrow phone, because the fallback font is wider.
