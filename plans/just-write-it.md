# Writing what just finished, without picking a job

**Goal:** say what happened in one go, even when it covers several jobs. The words are never lost, and never forced into one job.

## Decided by the owner

- Both ways of sorting: Claude suggests blocks right away when a key is set, and whatever isn't added is left for the publisher's next review.

## Decided while building

- It's the top of "Just finished" on `/now`. Picking one job stays below it. It takes over from the words box that was lower on that page. The one under "What happened?" on a day is unchanged.
- The words are saved before Claude is asked, so an error or a missing key loses nothing. Saving again from the same box changes the same words.
- "Now" for Claude is when the words were saved, not when it's asked, so "30 minutes just now" still means the same thing later.
- Unsorted words show on the timeline at the time they were saved, and count in the day's heading. They hold off a quiet nudge, and never add hours.
- They're sorted when every suggested block was added, when marked by hand, or when a publisher lists their id in `sorted`.
- A publisher reads them with `GET /api/ingest/DATE`, together with what's already filled in, so nothing is counted twice. It sends the result as ordinary spans and lines. This is new: before, the token could read only the gaps left.

## Steps

- [x] App, tests, and README
- [x] Copy review of the new words
- [x] Push (`f7f436e`)
- [x] Deploy (`c7e115c`)
- [x] Teach the publisher's review to read and sort them. Reading works on the live site; the first note it splits is still to come
- [ ] Claude key on the live install (the owner makes the key)
- [ ] A nudge arrives on an iPhone. Apple refused one with `400 {"reason":"BadWebPushTopic"}`; `c7e115c` changes the topic, which is the likely cause
