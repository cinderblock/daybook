import { z } from 'zod';

import type { CaptureSource, SourceCapture } from './types.ts';

const TIMEOUT = 20_000;
/** The most idea-du-jour sends at once. */
const LIMIT = 500;
/** Enough to recognize it. The rest is a tap away. */
const LENGTH = 120;

const Reply = z.object({
  items: z.array(
    z.object({
      id: z.string().min(1),
      createdTs: z.number(),
      kind: z.string(),
      title: z.string().nullable(),
      summary: z.string().nullable(),
      body: z.string(),
    }),
  ),
});

function shorten(text: string): string {
  const line = text.trim().replace(/\s+/g, ' ');
  if (line.length <= LENGTH) return line;
  return `${line
    .slice(0, LENGTH)
    .replace(/\s+\S*$/, '')
    .trimEnd()}…`;
}

/** Reads captures through the agent API of idea-du-jour, https://github.com/cinderblock/idea-du-jour. */
export class IdeaDuJour implements CaptureSource {
  constructor(
    private readonly url: string,
    private readonly token: string,
  ) {}

  async since(from: number): Promise<{ from: number; captures: SourceCapture[] }> {
    const response = await fetch(`${this.url}/api/items?${new URLSearchParams({ limit: String(LIMIT) })}`, {
      headers: { Authorization: `Bearer ${this.token}` },
      signal: AbortSignal.timeout(TIMEOUT),
    });
    if (!response.ok) {
      throw new Error(`idea-du-jour answered ${response.status}: ${(await response.text()).slice(0, 300)}`);
    }
    // Newest first.
    const { items } = Reply.parse(await response.json());
    const oldest = items.length < LIMIT ? from : Math.max(from, items.at(-1)!.createdTs);
    return {
      from: oldest,
      captures: items
        .filter(i => i.createdTs >= oldest)
        .map(i => ({
          id: i.id,
          at: i.createdTs,
          kind: i.kind,
          text: shorten(i.title || i.summary || i.body) || '(not transcribed yet)',
          url: `${this.url}/items/${encodeURIComponent(i.id)}`,
        })),
    };
  }
}
