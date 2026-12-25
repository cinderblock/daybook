# Sleep, and time that's skipped

**Goal:** show sleep and trimmed time with their own backgrounds, and keep track of sleep.

## Decided by the owner

- Different backgrounds for sleep and for condensed time.
- Daybook is "a bit of a sleep tracker".

## Decided while building

- One night per day, kept with the day it begins, though it can start the evening before. A nap is a "Not work" block.
- The phone reports no sleep, so Daybook offers the quiet stretch that covers most of the night (3 to 12 hours, with something recorded on both sides). It's drawn faint until it's saved, and only saved nights count toward the weekly average.
- Being at home isn't a sign of being awake. Activity, travel, work, meals, answers, and opening Daybook in the morning are.
- The night sits between the two days' timelines, squeezed to 12 px per hour. Any of it inside a timeline is drawn there to scale.
- Sleep stays in Daybook. It goes to neither LibreHours nor Claude.

## Steps

- [x] Bands, guess, saving, weekly average, tests, and README
- [ ] Push and deploy
- [ ] Copy review of the new words

## Later, only if asked

- Sleep from Apple Health, sent by an iPhone Shortcut. It needs something that records sleep, such as an Apple Watch.
