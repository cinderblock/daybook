import { fromAbsolute, parseDateTime, toZoned } from '@internationalized/date';

/** Work days run from 6 AM to 6 AM, so late-night work belongs to the evening it continues. */
export const DAY_START_HOUR = 6;
export const MINUTE = 60_000;

export const isWorkDate = (value: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The work day a moment falls in. */
export function workDateOf(at: number, timezone: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
    })
      .formatToParts(at)
      .map(x => [x.type, x.value]),
  );
  return addDays(`${p.year}-${p.month}-${p.day}`, Number(p.hour) < DAY_START_HOUR ? -1 : 0);
}

const clock = (at: number, timezone: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: timezone, hour: 'numeric', minute: '2-digit' })
    .format(at)
    .replace(/\s/g, ' ');

export const formatTime = clock;

/** 24-hour "HH:MM". */
export function clock24(at: number, timezone: string): string {
  const { hour, minute } = fromAbsolute(at, timezone);
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

export const isClock = (value: string): boolean => /^([01]\d|2[0-3]):[0-5]\d$/.test(value);

/** The moment a work day's clock shows "HH:MM". Before 6 AM is the next calendar date. Null: not a time. */
export function atClock(workDate: string, hhmm: string, timezone: string): number | null {
  if (!isClock(hhmm)) return null;
  const date = Number(hhmm.slice(0, 2)) < DAY_START_HOUR ? addDays(workDate, 1) : workDate;
  return toZoned(parseDateTime(`${date}T${hhmm}`), timezone)
    .toDate()
    .getTime();
}

/** When a work day begins: 6 AM. */
export const dayStart = (workDate: string, timezone: string): number => atClock(workDate, '06:00', timezone)!;

/** When a work day stops: 6 AM the next morning. */
export const dayEnd = (workDate: string, timezone: string): number => atClock(workDate, '05:59', timezone)! + MINUTE;

/** "2:05–2:50 PM", or "11:30 PM–12:15 AM" across noon or midnight. */
export function formatRange(from: number, to: number, timezone: string): string {
  const a = clock(from, timezone);
  const b = clock(to, timezone);
  return `${a.slice(-2) === b.slice(-2) ? a.slice(0, -3) : a}–${b}`;
}

/** "45 min", "7 h 40 min", or "2 days 3 h". */
export function formatDuration(ms: number): string {
  const minutes = Math.round(ms / MINUTE);
  const hours = Math.round(minutes / 60);
  const parts: [number, string][] =
    minutes < 24 * 60
      ? [
          [Math.floor(minutes / 60), 'h'],
          [minutes % 60, 'min'],
        ]
      : [
          [Math.floor(hours / 24), hours < 48 ? 'day' : 'days'],
          [hours % 24, 'h'],
        ];
  return parts
    .filter(([n]) => n > 0)
    .map(([n, unit]) => `${n} ${unit}`)
    .join(' ');
}

/** "Mar 28". */
export const formatMonthDay = (at: number, timezone: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: timezone, month: 'short', day: 'numeric' }).format(at);

export const formatDate = (date: string) =>
  new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' }).format(new Date(`${date}T00:00:00Z`));
