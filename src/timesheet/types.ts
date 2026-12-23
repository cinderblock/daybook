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
}

/** `problem` says why a line was left out; null means it's in the timesheet as a draft. */
export interface SendResult {
  id: string;
  problem: string | null;
}

export interface Timesheet {
  /** Jobs that take hours, by full name. */
  jobs(workDate: string): Promise<TimesheetJob[]>;
  /** Add drafts. Never changes a line that's already there, and never submits. */
  send(workDate: string, lines: OutLine[]): Promise<SendResult[]>;
  /** Where a person sees this day. */
  dayUrl(workDate: string): string;
}

export class TimesheetError extends Error {}
