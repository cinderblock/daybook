# Sending finished days without a tap

**Goal:** the hours of a reviewed day reach LibreHours by themselves. The tap on Send was the step that got forgotten, and days piled up.

## Decided by the owner

- The computer that reviews a day also has it sent, as drafts. Submitting stays the owner's.
- Daybook may correct a draft it added. It never changes a line that was edited in LibreHours.

## Decided while building

- `POST /api/ingest/DATE/send` does what the Send button does, for finished days only. The send-only token may use it. It answers with the lines, so the sender can tell the owner what was posted.
- Once a day has been sent, by either way, later answers and edits on it follow right away. Before, a sent job was closed here, so a gap filled in after the morning's send would have been refused.
- Each line keeps the hours and note it last sent (`sent_hours`, `sent_note`). A draft is corrected only while LibreHours still has exactly those, and it's still a draft. Otherwise the line says what to do there.
- Daybook doesn't delete in LibreHours. A line that drops to no hours says to remove it there.
- If LibreHours can't be reached, the change is kept and the Send button comes back. The daily nudge counts it, but not a change that can only be made in LibreHours.
- Lines sent before this existed couldn't be changed here after, so the migration takes what they say now as what was sent.

## Steps

- [x] Sending, corrections, tests, and README
- [x] Copy review
- [x] Push and deploy, live 2026-12-31
- [x] The sender uses it for real days: new drafts, and days that were already in LibreHours with the same ids
