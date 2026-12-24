/** Where calendar events come from, read-only. Google Calendar is the one backend. */
export interface SourceCalendar {
  id: string;
  name: string;
  /** The account's own calendar. Its id is the account's address. */
  primary: boolean;
}

export interface SourceEvent {
  /** The same in every calendar the event is on. Times of a repeating event share it. */
  uid: string;
  start: number;
  end: number;
  title: string;
  private: boolean;
}

export interface CalendarSource {
  /** Where the owner allows reading. `verifier` is a secret that `redeem` must repeat. */
  consentUrl(state: string, verifier: string): string;
  /** Trade the code that comes back for a lasting token. Null: the owner didn't allow everything it needs. */
  redeem(code: string, verifier: string): Promise<string | null>;
  calendars(token: string): Promise<SourceCalendar[]>;
  /** Events with a time of day that overlap the range, are marked busy, and weren't declined. */
  events(token: string, calendarId: string, from: number, to: number): Promise<SourceEvent[]>;
  /** Give up access. */
  revoke(token: string): Promise<void>;
}

/** It couldn't be read, in words for the person. */
export class CalendarError extends Error {
  /** Trying again won't help: the owner has to connect the account again. */
  readonly reconnect: boolean;
  constructor(message: string, { reconnect = false, cause }: { reconnect?: boolean; cause?: unknown } = {}) {
    super(message, { cause });
    this.reconnect = reconnect;
  }
}
