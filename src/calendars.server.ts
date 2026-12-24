import { GoogleCalendar } from './calendar/google.ts';
import { Calendars } from './calendars.ts';
import { config } from './config.server.ts';
import { db } from './db.server.ts';
import { sealWith } from './seal.ts';

/** Null without a Google client: calendars are then hidden, and the rest works the same. */
export const calendars: Calendars | null = config.google
  ? new Calendars(
      db,
      new GoogleCalendar({
        ...config.google,
        redirectUrl: `${config.publicBaseUrl}/calendar/callback`,
        testUrl: config.googleTestUrl,
      }),
      sealWith(config.authSecret, 'calendar tokens'),
      config.timezone,
    )
  : null;
