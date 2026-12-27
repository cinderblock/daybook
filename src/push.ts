import { eq } from 'drizzle-orm';
import * as webpush from 'web-push';
import { z } from 'zod';

import { type Db, schema } from './db/index.ts';

const { device, setting } = schema;
const KEYS = 'vapid';
/** A new nudge replaces one that wasn't delivered yet. Apple refused `nudge`, whose length no Base64 text can have. */
const TOPIC = 'checkins';
/** Kept apart, so a check-in nudge doesn't replace it. */
const LASTING_TOPIC = 'finished';

export interface Message {
  title: string;
  body: string;
  url: string;
  /** Still worth showing hours later, unlike a question about right now. */
  lasting?: boolean;
}
export type Delivery = 'sent' | 'gone' | { error: string };
/** Hands one message to one browser's push service. Tests use one that only remembers. */
export type Sender = (to: typeof device.$inferSelect, message: Message) => Promise<Delivery>;

/** This server's push identity: made once and kept, because every subscribed browser is tied to it. */
export function vapidKeys(db: Db): { publicKey: string; privateKey: string } {
  const read = () => db.select().from(setting).where(eq(setting.key, KEYS)).get()?.value;
  if (!read()) {
    db.insert(setting)
      .values({ key: KEYS, value: JSON.stringify(webpush.generateVAPIDKeys()) })
      .onConflictDoNothing()
      .run();
  }
  return JSON.parse(read()!);
}

export const webPush =
  (db: Db, subject: string): Sender =>
  async (to, message) => {
    try {
      await webpush.sendNotification(
        { endpoint: to.endpoint, keys: { p256dh: to.p256dh, auth: to.auth } },
        JSON.stringify(message),
        {
          vapidDetails: { subject, ...vapidKeys(db) },
          TTL: message.lasting ? 12 * 60 * 60 : 30 * 60,
          topic: message.lasting ? LASTING_TOPIC : TOPIC,
          urgency: 'high',
          timeout: 15_000,
        },
      );
      return 'sent';
    } catch (error) {
      const { statusCode, body } = error as { statusCode?: number; body?: string };
      // The browser unsubscribed, or the subscription expired. It never works again.
      if (statusCode === 404 || statusCode === 410) return 'gone';
      return { error: `${statusCode ?? ''} ${body || String(error)}`.trim() };
    }
  };

export const DeviceForm = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2000),
  p256dh: z.string().min(1).max(200),
  auth: z.string().min(1).max(100),
});

export function addDevice(db: Db, { endpoint, ...keys }: z.infer<typeof DeviceForm>): void {
  db.insert(device)
    .values({ endpoint, ...keys, createdAt: new Date() })
    .onConflictDoUpdate({ target: device.endpoint, set: keys })
    .run();
}

export function removeDevice(db: Db, endpoint: string): void {
  db.delete(device).where(eq(device.endpoint, endpoint)).run();
}

/** Send to every device, forgetting the ones that are gone. */
export async function notify(db: Db, send: Sender, message: Message): Promise<{ sent: number; errors: string[] }> {
  const devices = db.select().from(device).all();
  const results = await Promise.all(devices.map(async d => ({ d, result: await send(d, message) })));
  const errors: string[] = [];
  for (const { d, result } of results) {
    if (result === 'gone') removeDevice(db, d.endpoint);
    else if (result !== 'sent') errors.push(result.error);
  }
  return { sent: results.filter(r => r.result === 'sent').length, errors };
}
