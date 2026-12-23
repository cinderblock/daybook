import { z } from 'zod';

import { type OutLine, type SendResult, type Timesheet, TimesheetError } from './types.ts';

const Day = z.object({
  workDate: z.string(),
  entries: z.array(z.object({ id: z.string(), jobId: z.string().nullable(), durationSeconds: z.number() })),
  notes: z.array(
    z.object({
      id: z.string(),
      jobId: z.string().nullable(),
      text: z.string(),
      rolledIntoEntryId: z.string().nullable(),
      settled: z.string().nullable(),
    }),
  ),
  jobs: z.array(z.object({ id: z.string(), fullName: z.string(), bookable: z.boolean() })),
  /** Ids we sent that now stand for a line they were merged into. */
  aliases: z.record(z.string(), z.string()),
});
const Results = z.object({
  results: z.array(z.object({ opId: z.string(), ok: z.boolean(), error: z.unknown().optional() })),
});

/** LibreHours' agent API. Its token can add drafts and can't submit, so neither can this. */
export class LibreHours implements Timesheet {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  dayUrl(workDate: string): string {
    return `${this.url}/day/${workDate}`;
  }

  async jobs(workDate: string) {
    const day = await this.day(workDate);
    return day.jobs.filter(j => j.bookable).map(j => ({ fullName: j.fullName }));
  }

  async send(workDate: string, lines: OutLine[]): Promise<SendResult[]> {
    const day = await this.day(workDate);
    const problems = new Map<string, string | null>();
    const ops: { opId: string; type: string; deviceId: string; clientTime: number; payload: unknown }[] = [];
    for (const line of lines) {
      const job = day.jobs.find(j => j.fullName === line.job && j.bookable);
      if (!job) {
        problems.set(line.id, 'LibreHours has no open job by this name.');
        continue;
      }
      if (day.entries.some(e => e.id === line.id) || day.aliases[line.id]) {
        problems.set(line.id, null); // An earlier send got through, though we never heard back.
        continue;
      }
      const existing = day.entries.find(e => e.jobId === job.id);
      if (existing) {
        const hours = Math.round(existing.durationSeconds / 36) / 100;
        problems.set(line.id, `LibreHours already has ${hours} h on this job. Change it there.`);
        continue;
      }
      const pending = day.notes.filter(n => n.jobId === job.id && !n.rolledIntoEntryId && !n.settled);
      const durationSeconds = Math.round(line.hours * 3600);
      const base = { opId: line.opId, deviceId: 'daybook', clientTime: Date.now() };
      if (pending.length > 0) {
        // Notes typed in LibreHours become these hours, with their words first.
        const note = [...pending.map(n => n.text), line.note].filter(Boolean).join('; ');
        const noteIds = pending.map(n => n.id);
        ops.push({
          ...base,
          type: 'rollup.commit',
          payload: { workDate, lines: [{ entryId: line.id, jobId: job.id, note, noteIds, durationSeconds }] },
        });
      } else {
        ops.push({
          ...base,
          type: 'entry.create',
          payload: { entryId: line.id, jobId: job.id, note: line.note, workDate, durationSeconds },
        });
      }
    }
    if (ops.length > 0) {
      const { results } = Results.parse(await this.call('POST', '/api/agent/ops', { ops }));
      for (const line of lines) {
        if (problems.has(line.id)) continue;
        const result = results.find(r => r.opId === line.opId);
        problems.set(line.id, result?.ok ? null : refusal(result?.error));
      }
    }
    return lines.map(l => ({ id: l.id, problem: problems.get(l.id) ?? null }));
  }

  private async day(workDate: string) {
    const day = Day.parse(await this.call('GET', `/api/agent/day/${workDate}`));
    if (day.workDate !== workDate) {
      throw new TimesheetError(`LibreHours answered with ${day.workDate}, not ${workDate}. Nothing was sent.`);
    }
    return day;
  }

  private async call(method: 'GET' | 'POST', path: string, body?: unknown): Promise<unknown> {
    let response: Response;
    try {
      response = await fetch(this.url + path, {
        method,
        headers: {
          Authorization: `Bearer ${this.token}`,
          Accept: 'application/json',
          'Content-Type': 'application/json',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(20_000),
      });
    } catch (cause) {
      throw new TimesheetError("Couldn't reach LibreHours.", { cause });
    }
    if (response.status === 401) throw new TimesheetError('LibreHours refused the token. It needs a new one.');
    if (!response.ok) throw new TimesheetError(`LibreHours answered ${response.status}.`);
    return response.json();
  }
}

function refusal(error: unknown): string {
  const text = typeof error === 'string' ? error : (error as { message?: unknown } | undefined)?.message;
  return typeof text === 'string' && text ? text : 'LibreHours refused this line without saying why.';
}
