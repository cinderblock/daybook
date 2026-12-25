# Captures on the timeline

**Goal:** show what was captured in idea-du-jour as marks on the day it was made.

## Decided by the owner

- Link the two apps rather than merge them. Daybook only reads, and idea-du-jour stays where captures are sorted.

## Decided while building

- idea-du-jour gets a third kind of token, `read`. Its other tokens can write, and Daybook has no reason to.
- Daybook keeps a copy of the last 30 days, read every five minutes and at start: the time, kind, link, and the first 120 characters of the title, summary, or words.
- A capture is a moment. It adds no hours and fills no gap. It stretches the timeline, and it's a sign of being awake for the sleep guess.
- Captures stay in Daybook. They go to neither LibreHours nor Claude, and aren't put in notes.
- Without `IDEA_DU_JOUR_URL` and `IDEA_DU_JOUR_TOKEN` there are no captures, and nothing says so. After 30 minutes without a good read, the bottom bar does.

## Steps

- [x] Daybook: reading, marks, tests, and README
- [x] idea-du-jour: `read` tokens, on branch `read-tokens`, tried against a real build
- [x] Copy review
- [x] Push Daybook. Without the two settings nothing changes there.
- [x] Push idea-du-jour (owner said yes)
- [x] Deploy both new images: automatic, or sooner on the owner's yes
- [x] Owner makes a read token on idea-du-jour's setup page
- [x] Owner's yes: the deployment's two new settings
