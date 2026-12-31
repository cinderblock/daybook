import { z } from 'zod';

import { type OutLine, type SendResult, type Timesheet, TimesheetError } from './types.ts';

const Day = z.object({
  workDate: z.string(),
  entries: z.array(
    z.object({
      id: z.string(),
      jobId: z.string().nullable(),
      durationSeconds: z.number(),
      note: z.string().nullable(),
      status: z.string(),
    }),
  ),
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

/** LibreHours' agent API. Its token can add and change drafts and can't submit, so neither can this. */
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
    const ops: { opId: string; line: string; type: string; payload: unknown }[] = [];
    for (const line of lines) {
      if (line.sent) {
        const problem = whyKeep(day, line, line.sent);
        if (problem !== undefined) {
          problems.set(line.id, problem);
          continue;
        }
        ops.push({
          // Each change is an op of its own: the line's was used up by adding it.
          opId: crypto.randomUUID(),
          line: line.id,
          type: 'entry.update',
          payload: { entryId: line.id, note: line.note, durationSeconds: seconds(line.hours) },
        });
        continue;
      }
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
        problems.set(line.id, `LibreHours already has ${hoursOf(existing)} h on this job. Change it there.`);
        continue;
      }
      const pending = day.notes.filter(n => n.jobId === job.id && !n.rolledIntoEntryId && !n.settled);
      const durationSeconds = seconds(line.hours);
      const base = { opId: line.opId, line: line.id };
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
      const body = { ops: ops.map(({ line: _, ...op }) => ({ ...op, deviceId: 'daybook', clientTime: Date.now() })) };
      const { results } = Results.parse(await this.call('POST', '/api/agent/ops', body));
      for (const op of ops) {
        const result = results.find(r => r.opId === op.opId);
        problems.set(op.line, result?.ok ? null : refusal(result?.error));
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

const seconds = (hours: number) => Math.round(hours * 3600);
const hoursOf = (entry: { durationSeconds: number }) => Math.round(entry.durationSeconds / 36) / 100;

/** Why a line sent before can't be corrected. Null: it's already right. Undefined: it can. */
function whyKeep(
  { entries }: z.infer<typeof Day>,
  line: OutLine,
  sent: { hours: number; note: string },
): string | null | undefined {
  const entry = entries.find(e => e.id === line.id);
  if (!entry) return line.hours === 0 ? null : 'This line was removed in LibreHours. Add it there.';
  const has = (l: { hours: number; note: string }) =>
    entry.durationSeconds === seconds(l.hours) && (entry.note ?? '').trim() === l.note.trim();
  if (has(line)) return null;
  const hours = hoursOf(entry);
  if (entry.status !== 'draft') return `LibreHours has ${hours} h, already submitted. Change it there.`;
  if (!has(sent)) return `This line was edited in LibreHours, which has ${hours} h. Change it there.`;
  if (line.hours === 0)
    return `Daybook can't remove a line from LibreHours, which still has ${hours} h. Remove it there.`;
  return undefined;
}

function refusal(error: unknown): string {
  const text = typeof error === 'string' ? error : (error as { message?: unknown } | undefined)?.message;
  return typeof text === 'string' && text ? text : 'LibreHours refused this line without saying why.';
}
