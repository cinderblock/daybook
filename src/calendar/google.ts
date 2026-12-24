import { createHash } from 'node:crypto';

import { z } from 'zod';

import { CalendarError, type CalendarSource, type SourceCalendar, type SourceEvent } from './types.ts';

/** The narrowest pair that can list calendars and read events. */
const SCOPES = [
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events.readonly',
];
const TIMEOUT = 20_000;
/** Ask for a new access token this long before the old one runs out. */
const MARGIN = 60_000;

const Tokens = z.object({
  access_token: z.string(),
  expires_in: z.number(),
  scope: z.string(),
  refresh_token: z.string().optional(),
});
const Calendars = z.object({
  nextPageToken: z.string().optional(),
  items: z
    .array(
      z.object({
        id: z.string(),
        summary: z.string().default(''),
        summaryOverride: z.string().optional(),
        primary: z.boolean().default(false),
      }),
    )
    .default([]),
});
/** Empty for an all-day event, which has a `date` in place of `dateTime`. */
const Time = z.object({ dateTime: z.iso.datetime({ offset: true }).optional() }).default({});
const Events = z.object({
  nextPageToken: z.string().optional(),
  items: z
    .array(
      z.object({
        iCalUID: z.string(),
        summary: z.string().default(''),
        start: Time,
        end: Time,
        transparency: z.string().default('opaque'),
        visibility: z.string().default('default'),
        attendees: z.array(z.object({ self: z.boolean().default(false), responseStatus: z.string() })).default([]),
      }),
    )
    .default([]),
});

interface Options {
  clientId: string;
  clientSecret: string;
  redirectUrl: string;
  /** One address that stands in for all of Google's, for tests. */
  testUrl?: string | null;
}

export class GoogleCalendar implements CalendarSource {
  /** Short-lived access tokens, by the lasting token they came from. */
  private readonly access = new Map<string, { value: string; until: number }>();
  private readonly urls;

  constructor(private readonly options: Options) {
    const { testUrl } = options;
    this.urls = {
      consent: `${testUrl ?? 'https://accounts.google.com'}/o/oauth2/v2/auth`,
      token: `${testUrl ?? 'https://oauth2.googleapis.com'}/token`,
      revoke: `${testUrl ?? 'https://oauth2.googleapis.com'}/revoke`,
      api: `${testUrl ?? 'https://www.googleapis.com'}/calendar/v3`,
    };
  }

  consentUrl(state: string, verifier: string): string {
    const query = new URLSearchParams({
      client_id: this.options.clientId,
      redirect_uri: this.options.redirectUrl,
      response_type: 'code',
      scope: SCOPES.join(' '),
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
      access_type: 'offline',
      // Choosing lets a second account in. Without asking for consent again, Google leaves out the lasting token.
      prompt: 'select_account consent',
    });
    return `${this.urls.consent}?${query}`;
  }

  async redeem(code: string, verifier: string): Promise<string | null> {
    const tokens = await this.tokens({
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: this.options.redirectUrl,
    });
    const granted = tokens.scope.split(' ');
    // Google lets people allow only some of what was asked.
    if (!SCOPES.every(s => granted.includes(s))) return null;
    if (!tokens.refresh_token) throw new Error('Google sent no refresh token');
    return tokens.refresh_token;
  }

  async calendars(token: string): Promise<SourceCalendar[]> {
    const query = { maxResults: '250', fields: 'nextPageToken,items(id,summary,summaryOverride,primary)' };
    const items = await this.pages(token, '/users/me/calendarList', Calendars, new URLSearchParams(query));
    return items.map(c => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, primary: c.primary }));
  }

  async events(token: string, calendarId: string, from: number, to: number): Promise<SourceEvent[]> {
    const query = new URLSearchParams({
      singleEvents: 'true',
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      maxResults: '2500',
      // With more guests than this, only the account's own entry comes.
      maxAttendees: '1',
      // Guests' names, places, and descriptions aren't asked for.
      fields:
        'nextPageToken,items(iCalUID,summary,start/dateTime,end/dateTime,transparency,visibility,attendees(self,responseStatus))',
    });
    // Not working locations, birthdays, or time out of office, which don't say what someone was doing.
    for (const type of ['default', 'focusTime', 'fromGmail']) query.append('eventTypes', type);
    const items = await this.pages(token, `/calendars/${encodeURIComponent(calendarId)}/events`, Events, query);
    return items.flatMap(e => {
      if (!e.start.dateTime || !e.end.dateTime || e.transparency === 'transparent') return [];
      if (e.attendees.some(a => a.self && a.responseStatus === 'declined')) return [];
      return {
        uid: e.iCalUID,
        start: Date.parse(e.start.dateTime),
        end: Date.parse(e.end.dateTime),
        title: e.summary.trim(),
        private: e.visibility === 'private' || e.visibility === 'confidential',
      };
    });
  }

  async revoke(token: string): Promise<void> {
    this.access.delete(token);
    const response = await this.fetch(this.urls.revoke, { method: 'POST', body: new URLSearchParams({ token }) });
    if (response.ok) return;
    const body = await response.text();
    // Already dead is as good as given up.
    if (!body.includes('invalid_token')) throw refused(response.status, body);
  }

  private async pages<T>(
    token: string,
    path: string,
    schema: z.ZodType<{ items: T[]; nextPageToken?: string }>,
    query: URLSearchParams,
  ): Promise<T[]> {
    const url = new URL(`${this.urls.api}${path}?${query}`);
    const items: T[] = [];
    for (;;) {
      const headers = { Authorization: `Bearer ${await this.accessFor(token)}` };
      const response = await this.fetch(url, { headers });
      if (response.status === 401) this.access.delete(token);
      if (!response.ok) throw refused(response.status, await response.text());
      const page = schema.parse(await response.json());
      items.push(...page.items);
      if (!page.nextPageToken) return items;
      url.searchParams.set('pageToken', page.nextPageToken);
    }
  }

  private async accessFor(token: string): Promise<string> {
    const held = this.access.get(token);
    if (held && held.until > Date.now()) return held.value;
    const { access_token, expires_in } = await this.tokens({ grant_type: 'refresh_token', refresh_token: token });
    this.access.set(token, { value: access_token, until: Date.now() + expires_in * 1000 - MARGIN });
    return access_token;
  }

  private async tokens(grant: Record<string, string>): Promise<z.infer<typeof Tokens>> {
    const { clientId, clientSecret } = this.options;
    const body = new URLSearchParams({ ...grant, client_id: clientId, client_secret: clientSecret });
    const response = await this.fetch(this.urls.token, { method: 'POST', body });
    if (response.ok) return Tokens.parse(await response.json());
    const text = await response.text();
    if (text.includes('invalid_grant')) {
      throw new CalendarError('Google no longer lets Daybook in. Connect the account again.', {
        reconnect: true,
        cause: text,
      });
    }
    throw refused(response.status, text);
  }

  private async fetch(url: string | URL, init: RequestInit): Promise<Response> {
    try {
      return await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
    } catch (cause) {
      throw new CalendarError("Couldn't reach Google Calendar.", { cause });
    }
  }
}

const refused = (status: number, body: string) =>
  new CalendarError(`Google Calendar refused the request (${status}).`, { cause: body });
