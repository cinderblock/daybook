import { mkdir, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { MINUTE } from './time.ts';

/**
 * Camera stills from a gap, to jog the memory. Other people may be in them, so they go after a few days. They are files
 * and not rows, because a backup of the database would keep them for longer.
 */

const KEEP = 4 * 24 * 60 * MINUTE;
export const MAX_STILL = 1024 * 1024;
const NAME = /^(\d+)\.jpg$/;

export class Stills {
  constructor(private readonly dir: string) {}

  private path(at: number): string {
    return join(this.dir, `${at}.jpg`);
  }

  /** Everything kept, by when it was taken. */
  private async all(): Promise<number[]> {
    const names = await readdir(this.dir).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
    return names.flatMap(n => Number(NAME.exec(n)?.[1] ?? [])).sort((a, b) => a - b);
  }

  /** Takes in one JPEG. Returns why not, or null. */
  async save(at: number, image: Uint8Array, now: number): Promise<string | null> {
    if (at > now) return 'That is still to come.';
    if (at <= now - KEEP) return 'That is older than stills are kept.';
    if (image.length > MAX_STILL) return 'That is over 1 MB.';
    if (image[0] !== 0xff || image[1] !== 0xd8) return 'That is not a JPEG.';
    await mkdir(this.dir, { recursive: true });
    await Bun.write(this.path(at), image);
    return null;
  }

  async between(from: number, to: number, now: number): Promise<number[]> {
    return (await this.all()).filter(t => t >= from && t < to && t > now - KEEP);
  }

  async read(at: number, now: number): Promise<Uint8Array<ArrayBuffer> | null> {
    const file = Bun.file(this.path(at));
    return at > now - KEEP && (await file.exists()) ? file.bytes() : null;
  }

  async removeOld(now: number): Promise<void> {
    for (const t of await this.all()) if (t <= now - KEEP) await rm(this.path(t));
  }
}
