export interface FakeItem {
  id: string;
  createdTs: number;
  kind: string;
  title: string | null;
  summary: string | null;
  body: string;
}

/** A stand-in for idea-du-jour's agent API, over real HTTP, for tests. */
export class FakeIdeaDuJour {
  readonly token = 'idj_read_test';
  items: FakeItem[] = [];
  /** Fail every request with this status. */
  down: number | null = null;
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

  private answer(request: Request): Response {
    const { pathname, searchParams } = new URL(request.url);
    if (this.down) return Response.json({ error: 'The test asked for this error' }, { status: this.down });
    if (request.headers.get('authorization') !== `Bearer ${this.token}`) {
      return Response.json({ error: 'invalid token' }, { status: 401 });
    }
    if (pathname !== '/api/items') return Response.json({ error: 'not found' }, { status: 404 });
    const newest = this.items.toSorted((a, b) => b.createdTs - a.createdTs);
    // The real one sends more than this about each, which must not matter.
    const items = newest.slice(0, Number(searchParams.get('limit') ?? 100)).map(i => ({ ...i, tags: [], audio: null }));
    return Response.json({ items });
  }
}

if (import.meta.main) {
  const fake = new FakeIdeaDuJour(Number(process.env.FAKE_PORT));
  // The app reads this as it starts, so what's there is set here.
  fake.items = JSON.parse(process.env.FAKE_ITEMS!);
  console.log(`fake idea-du-jour on ${fake.url}`);
}
