import { createHash } from 'node:crypto';

type Json = Record<string, unknown>;
export interface FakeAccount {
  calendars: { id: string; summary: string; primary?: boolean }[];
  /** By calendar id, as Google's API would send them. */
  events: Record<string, Json[]>;
}

/** A timed event, as Google sends it. */
export const googleEvent = (summary: string, start: string, end: string, more: Json = {}): Json => ({
  iCalUID: `${summary}@example.com`,
  summary,
  start: { dateTime: start },
  end: { dateTime: end },
  ...more,
});

/** A stand-in for Google's sign-in and Calendar API, over real HTTP, for tests. Its owner agrees to everything. */
export class FakeGoogle {
  readonly client = { clientId: 'client.example.com', clientSecret: 'google-secret' };
  readonly accounts: Record<string, FakeAccount> = {};
  /** Who agrees next, and to what. Without `scope`, to everything. */
  consent: { email: string; scope?: string } = { email: 'me@example.com' };
  /** Lasting tokens that still work, by the account they open. */
  readonly tokens = new Map<string, string>();
  /** Fail every request with this status. */
  down: number | null = null;
  /** Split lists into pages this long. */
  pageSize = 100;
  readonly queries: URLSearchParams[] = [];
  private readonly codes = new Map<string, { email: string; scope: string; challenge: string; redirect: string }>();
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
    const { pathname, searchParams: query } = new URL(request.url);
    // End-to-end tests run this in its own process, and set it up here.
    if (pathname === '/accounts') {
      Object.assign(this.accounts, await request.json());
      return new Response(null, { status: 204 });
    }
    const fail = (status: number, error: string) => Response.json({ error }, { status });
    if (this.down) return fail(this.down, 'The test asked for this error');

    if (pathname === '/o/oauth2/v2/auth') {
      if (query.get('client_id') !== this.client.clientId) return fail(401, 'invalid_client');
      if (query.get('access_type') !== 'offline' || !query.get('prompt')?.includes('consent')) {
        return fail(400, 'This would bring no lasting token');
      }
      const code = crypto.randomUUID();
      this.codes.set(code, {
        email: this.consent.email,
        scope: this.consent.scope ?? query.get('scope')!,
        challenge: query.get('code_challenge')!,
        redirect: query.get('redirect_uri')!,
      });
      const back = new URL(query.get('redirect_uri')!);
      back.search = new URLSearchParams({ code, state: query.get('state')! }).toString();
      return Response.redirect(back.href, 302);
    }

    if (pathname === '/token') {
      const form = new URLSearchParams(await request.text());
      if (form.get('client_secret') !== this.client.clientSecret) return fail(401, 'invalid_client');
      const reply = { expires_in: 3600, token_type: 'Bearer' };
      if (form.get('grant_type') === 'refresh_token') {
        const token = form.get('refresh_token')!;
        if (!this.tokens.has(token)) return fail(400, 'invalid_grant');
        return Response.json({ ...reply, access_token: `access ${token}`, scope: '' });
      }
      const asked = this.codes.get(form.get('code')!);
      this.codes.delete(form.get('code')!);
      const challenge = createHash('sha256').update(form.get('code_verifier')!).digest('base64url');
      if (!asked || asked.challenge !== challenge || asked.redirect !== form.get('redirect_uri')) {
        return fail(400, 'invalid_grant');
      }
      const token = crypto.randomUUID();
      this.tokens.set(token, asked.email);
      return Response.json({ ...reply, access_token: `access ${token}`, refresh_token: token, scope: asked.scope });
    }

    if (pathname === '/revoke') {
      const known = this.tokens.delete(new URLSearchParams(await request.text()).get('token')!);
      return known ? Response.json({}) : fail(400, 'invalid_token');
    }

    const email = this.tokens.get(request.headers.get('authorization')?.replace('Bearer access ', '') ?? '');
    if (!email) return fail(401, 'UNAUTHENTICATED');
    const account = this.accounts[email]!;
    this.queries.push(query);
    if (pathname === '/calendar/v3/users/me/calendarList') return this.page(account.calendars, query);
    const id = /^\/calendar\/v3\/calendars\/([^/]+)\/events$/.exec(pathname)?.[1];
    const events = id && account.events[decodeURIComponent(id)];
    if (!events) return fail(404, 'notFound');
    const from = Date.parse(query.get('timeMin')!);
    const to = Date.parse(query.get('timeMax')!);
    const at = (e: Json, side: 'start' | 'end') => {
      const { dateTime, date } = e[side] as { dateTime?: string; date?: string };
      return Date.parse(dateTime ?? `${date}T00:00:00Z`);
    };
    return this.page(
      events.filter(e => at(e, 'end') > from && at(e, 'start') < to),
      query,
    );
  }

  private page(all: unknown[], query: URLSearchParams): Response {
    const from = Number(query.get('pageToken') ?? 0);
    const next = from + this.pageSize;
    return Response.json({
      items: all.slice(from, next),
      nextPageToken: next < all.length ? String(next) : undefined,
    });
  }
}

if (import.meta.main) {
  const fake = new FakeGoogle(Number(process.env.FAKE_PORT));
  console.log(`fake Google on ${fake.url}`);
}
