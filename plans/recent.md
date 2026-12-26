# Saying what just finished

**Goal:** record the last hour or two as easily as the next one, such as "an hour on one thing since I got here, then 30 minutes on another".

## Decided while building

- It's part of the check-in on `/now`, as "Just finished" beside "Starting now". It isn't a new page.
- It works backward from now. Saving one thing moves the end to where that thing began, so the next one said is the one before it.
- It can also begin at the arrival where you were then, or where what was said before it ended.
- It never replaces what was already said (`addBlock`), and only lengths that fit are offered.
- Something said within the last 10 minutes still counts as the latest thing, so taking a moment between the two is fine.
- The words box gets the same rule in its instructions to Claude: rough lengths count back from now, and an arrival beats "about an hour".

## Steps

- [x] Check-in, words box, tests, and README
- [x] Copy review of the new words
- [x] Push (`a816cde`)
- [ ] Deploy: approved by the owner and pinned, waiting for the deployment's CI to resume
