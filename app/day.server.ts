import { assistant } from '../src/assistant.server.ts';
import { config } from '../src/config.server.ts';
import { readDay } from '../src/days.ts';
import { db } from '../src/db.server.ts';
import { readMeals } from '../src/meals.ts';
import { readNight, sleepBetween } from '../src/sleep.ts';
import { readSorting } from '../src/sorting.ts';
import { stills } from '../src/stills.server.ts';
import { clock24, isWorkDate, workDateOf } from '../src/time.ts';
import { timesheet } from '../src/timesheet.server.ts';

/** Everything one day in the feed shows. */
export async function loadDay(date: string) {
  const now = Date.now();
  const day = isWorkDate(date) ? readDay(db, date, now) : null;
  if (!day) throw new Response('No such day', { status: 404 });
  const { timeline } = day;
  return {
    day,
    pictures: timeline ? await stills.between(timeline.start, timeline.end, now) : [],
    night: readNight(db, day, now, config.timezone),
    /** Sleep inside the timeline, such as when something was recorded before 6 AM. */
    asleep: timeline ? sleepBetween(db, timeline) : [],
    meals: readMeals(db, day.workDate, config.timezone),
    /** Null on any day but today. */
    clock: workDateOf(now, config.timezone) === day.workDate ? clock24(now, config.timezone) : null,
    timesheetUrl: timesheet.dayUrl(day.workDate),
    sorting: assistant && readSorting(db, day.workDate),
  };
}
export type DayData = Awaited<ReturnType<typeof loadDay>>;
