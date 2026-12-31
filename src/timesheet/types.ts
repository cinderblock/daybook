/** Where approved hours go. LibreHours is the one backend. */
export interface TimesheetJob {
  fullName: string;
}

export interface OutLine {
  id: string;
  opId: string;
  job: string;
  hours: number;
  note: string;
  /** What was sent before. Null: nothing yet. */
  sent: { hours: number; note: string } | null;
}

/** `problem` says why a line was left out; null means the timesheet has it as a draft. */
export interface SendResult {
  id: string;
  problem: string | null;
}

export interface Timesheet {
  /** Jobs that take hours, by full name. */
  jobs(workDate: string): Promise<TimesheetJob[]>;
  /**
   * Add drafts, and correct the ones sent before. One that isn't a draft any more, or was changed there since, is left
   * alone, and so is any line that didn't come from here. Never submits.
   */
  send(workDate: string, lines: OutLine[]): Promise<SendResult[]>;
  /** Where a person sees this day. */
  dayUrl(workDate: string): string;
}

export class TimesheetError extends Error {}
