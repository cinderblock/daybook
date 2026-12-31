interface Op {
  opId: string;
  type: string;
  payload: Record<string, unknown>;
}
interface Entry {
  id: string;
  jobId: string;
  durationSeconds: number;
  note: string;
  status: string;
  /** Null: on every day. */
  workDate: string | null;
}

/** A stand-in for LibreHours' agent API, over real HTTP, for tests. */
export class FakeLibreHours {
  readonly token = 'lh_test';
  readonly ops: Op[] = [];
  readonly entries: Entry[] = [];
  readonly notes: { id: string; jobId: string; text: string; rolledIntoEntryId: null; settled: null }[] = [];
  refuse: string | null = null;
  private readonly server;

  constructor(port = 0) {
    this.server = Bun.serve({ port, hostname: '127.0.0.1', fetch: r => this.answer(r) });
  }

  get url(): string {
    return `http://127.0.0.1:${this.server.port}`;
  }

  stop(): void {
    void this.server.stop(true);
  }

  private async answer(request: Request): Promise<Response> {
    if (request.headers.get('authorization') !== `Bearer ${this.token}`) return new Response(null, { status: 401 });
    const path = new URL(request.url).pathname;
    if (path.startsWith('/api/agent/day/')) {
      const workDate = path.split('/').at(-1)!;
      const job = (id: string, fullName: string, bookable = true) => ({ id, fullName, bookable });
      return Response.json({
        workDate,
        entries: this.entries.filter(e => (e.workDate ?? workDate) === workDate),
        notes: this.notes,
        aliases: {},
        jobs: [
          job('cust', 'Acme', false),
          job('job-widget', 'Acme:Widget'),
          job('job-admin', 'Internal:Administrative Work'),
          job('job-web', 'Globex:Website'),
          job('job-tools', 'Internal:Tools'),
        ],
      });
    }
    if (path === '/api/agent/ops') {
      const { ops } = (await request.json()) as { ops: Op[] };
      if (!this.refuse) for (const op of ops) this.take(op);
      return Response.json({
        results: ops.map(o => ({ opId: o.opId, ok: !this.refuse, error: this.refuse ?? undefined })),
      });
    }
    return new Response(null, { status: 404 });
  }

  private take(op: Op): void {
    this.ops.push(op);
    const p = op.payload as Partial<Entry> & { entryId: string; lines?: (Entry & { entryId: string })[] };
    const add = (e: Partial<Entry> & { entryId: string }) =>
      this.entries.push({
        id: e.entryId,
        jobId: e.jobId!,
        durationSeconds: e.durationSeconds!,
        note: e.note!,
        status: 'draft',
        workDate: p.workDate!,
      });
    if (op.type === 'entry.create') add(p);
    if (op.type === 'rollup.commit') p.lines!.forEach(add);
    if (op.type === 'entry.update') {
      const { durationSeconds, note } = p;
      Object.assign(
        this.entries.find(e => e.id === p.entryId)!,
        { durationSeconds, note },
      );
    }
  }
}

if (import.meta.main) {
  const fake = new FakeLibreHours(Number(process.env.FAKE_PORT));
  console.log(`fake LibreHours on ${fake.url}`);
}
