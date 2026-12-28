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
import { type Label, hidesTodo, showDay, showsEither } from '../src/views.ts';
import { readWorkouts } from '../src/workouts.ts';

/** What one day in the feed shows under these labels. The rest is never sent to the browser. */
export async function loadDay(date: string, shown: readonly Label[]) {
  const now = Date.now();
  const full = isWorkDate(date) ? readDay(db, date, now) : null;
  if (!full) throw new Response('No such day', { status: 404 });
  const day = showDay(full, shown);
  const { timeline } = day;
  return {
    day,
    shown,
    /** Something that's waiting for an answer, or to be sent, was left out. */
    hidesTodo: hidesTodo(full, day),
    pictures: timeline && shown.includes('work') ? await stills.between(timeline.start, timeline.end, now) : [],
    night: readNight(db, day, now, config.timezone, shown),
    /** Sleep inside the timeline, such as when something was recorded before 6 AM. */
    asleep: timeline && shown.includes('sleep') ? sleepBetween(db, timeline) : [],
    meals: shown.includes('food') ? readMeals(db, day.workDate, config.timezone) : [],
    workouts: shown.includes('workouts') ? readWorkouts(db, day.workDate, config.timezone) : [],
    /** Null on any day but today. */
    clock: workDateOf(now, config.timezone) === day.workDate ? clock24(now, config.timezone) : null,
    timesheetUrl: timesheet.dayUrl(day.workDate),
    sorting: assistant && showsEither(shown) ? readSorting(db, day.workDate) : null,
  };
}
export type DayData = Awaited<ReturnType<typeof loadDay>>;
