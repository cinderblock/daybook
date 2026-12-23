type Json = Record<string, unknown>;

/** A stand-in for the Claude API, over real HTTP, for tests. It answers with what it was told to. */
export class FakeClaude {
  readonly key = 'sk-test';
  readonly requests: { system: string; content: unknown; effort: string }[] = [];
  /** What to answer next: the structured reply itself, or `raw` parts of a message, or an error status. */
  readonly next: { reply?: unknown; raw?: Json; status?: number }[] = [];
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

  /** What the last request said, as one text. */
  get lastText(): string {
    const content = this.requests.at(-1)!.content as string | { type: string; text?: string }[];
    return typeof content === 'string' ? content : content.map(c => c.text ?? '').join('\n\n');
  }

  private async answer(request: Request): Promise<Response> {
    const { pathname } = new URL(request.url);
    // End-to-end tests run this in its own process, and say here what comes next.
    if (pathname === '/next') {
      this.next.push((await request.json()) as (typeof this.next)[number]);
      return new Response(null, { status: 204 });
    }
    const fail = (status: number, message: string) =>
      Response.json({ type: 'error', error: { type: 'test_error', message } }, { status });
    if (pathname !== '/v1/messages') return fail(404, 'No such address');
    if (request.headers.get('authorization') !== `Bearer ${this.key}`) return fail(401, 'invalid key');
    const body = (await request.json()) as Json & { output_config: { effort: string; format: Json } };
    // What this model really refuses.
    if ('temperature' in body || 'thinking' in body) return fail(400, 'Not supported for this model');
    if (body.fallbacks && !request.headers.get('anthropic-beta')?.includes('server-side-fallback-2026-07-01')) {
      return fail(400, 'fallbacks needs its beta header');
    }
    if (body.output_config.format.type !== 'json_schema') return fail(400, 'No schema');
    const messages = body.messages as { content: unknown }[];
    this.requests.push({
      system: body.system as string,
      content: messages[0]!.content,
      effort: body.output_config.effort,
    });
    const next = this.next.shift();
    if (!next) return fail(400, 'The test gave no reply for this request');
    if (next.status) return fail(next.status, 'The test asked for this error');
    return Response.json({
      id: 'msg_test',
      type: 'message',
      role: 'assistant',
      model: body.model,
      content: [{ type: 'text', text: JSON.stringify(next.reply) }],
      stop_reason: 'end_turn',
      stop_sequence: null,
      usage: { input_tokens: 1, output_tokens: 1 },
      ...next.raw,
    });
  }
}

if (import.meta.main) {
  const fake = new FakeClaude(Number(process.env.FAKE_PORT));
  console.log(`fake Claude on ${fake.url}`);
}
