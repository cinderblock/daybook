import { gt } from 'drizzle-orm';

import { momentAt } from './checkin.ts';
import { unsentDays } from './days.ts';
import { type Db, schema } from './db/index.ts';
import { everyMinute } from './every-minute.ts';
import { type Nudge, nudgeDue } from './nudge.ts';
import { type Message, type Sender, notify } from './push.ts';
import { MINUTE, atClock, dayStart, formatDate, formatRange, formatTime, workDateOf } from './time.ts';

const { device, nudge } = schema;
const DAY = 24 * 60 * MINUTE;
/** When to ask about days still to send: late enough for a morning review to have arrived. */
const ASK_TO_SEND = '10:00';

export function wording(n: Nudge, timezone: string): Message {
  if (n.kind === 'unsent') {
    const oldest = n.days[0]!;
    const many = n.days.length > 1;
    return {
      title: many ? `${n.days.length} days to send` : '1 day to send',
      body: many ? `Start with ${formatDate(oldest)}, ${oldest}.` : `${formatDate(oldest)}, ${oldest}, is ready.`,
      url: `/day/${oldest}?nudge=`,
      lasting: true,
    };
  }
  const at = formatTime(n.about, timezone);
  if (n.kind === 'event') {
    const { start, title, private: hidden } = n.event;
    return {
      // Notifications show on a locked phone.
      title: `${hidden ? 'Private event' : title}, ${formatRange(start, n.about, timezone)}`,
      body: 'What was it for?',
      url: `/day/${workDateOf(start, timezone)}?nudge=&event=${start}`,
    };
  }
  const job = n.job?.slice(n.job.lastIndexOf(':') + 1);
  if (n.kind === 'quiet') {
    return { title: `Quiet since ${at}`, body: job ? `Still on ${job}?` : 'What are you up to?', url: '/now' };
  }
  const what = n.note || job || 'Your break';
  return { title: `${what}: until ${at}`, body: "Time's up. Still at it?", url: '/now' };
}

/** Days still to send, asked about once each day until they're sent. */
function unsentDue(db: Db, sent: { kind: Nudge['kind']; at: number }[], now: number, timezone: string): Nudge | null {
  const today = workDateOf(now, timezone);
  if (now < atClock(today, ASK_TO_SEND, timezone)!) return null;
  if (sent.some(n => n.kind === 'unsent' && workDateOf(n.at, timezone) === today)) return null;
  const days = unsentDays(db, today);
  return days[0] ? { kind: 'unsent', about: dayStart(days[0], timezone), days } : null;
}

/** Send the nudge that's due, if any. Nothing is used up while no device could show it. */
export async function runNudges(db: Db, send: Sender, now: number, timezone: string): Promise<Nudge | null> {
  if (!db.select().from(device).limit(1).get()) return null;
  const sent = db
    .select()
    .from(nudge)
    .where(gt(nudge.sentAt, new Date(now - DAY)))
    .all()
    .map(n => ({ kind: n.kind, about: n.about.getTime(), at: n.sentAt.getTime() }));
  const due = nudgeDue(momentAt(db, now, timezone), sent) ?? unsentDue(db, sent, now, timezone);
  if (!due) return null;
  // Recorded first: a crash while sending costs one nudge, not a nudge every minute.
  db.insert(nudge)
    .values({ kind: due.kind, about: new Date(due.about), sentAt: new Date(now) })
    .run();
  const { errors } = await notify(db, send, wording(due, timezone));
  for (const e of errors) console.error(`A nudge wasn't delivered: ${e}`);
  return due;
}

export const startNudges = (db: Db, send: Sender, timezone: string): void =>
  everyMinute('Checking for nudges', () => runNudges(db, send, Date.now(), timezone));
