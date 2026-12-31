import { index, integer, primaryKey, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const at = (name: string) => integer(name, { mode: 'timestamp_ms' });
const flag = (name: string) => integer(name, { mode: 'boolean' });

// ---- Sign-in (better-auth and its passkey plugin own these) ----

export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: flag('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});

export const session = sqliteTable('session', {
  id: text('id').primaryKey(),
  expiresAt: at('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
});

export const account = sqliteTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: at('access_token_expires_at'),
  refreshTokenExpiresAt: at('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});

export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: at('expires_at').notNull(),
  createdAt: at('created_at').notNull(),
  updatedAt: at('updated_at').notNull(),
});

export const passkey = sqliteTable('passkey', {
  id: text('id').primaryKey(),
  name: text('name'),
  publicKey: text('public_key').notNull(),
  userId: text('user_id')
    .notNull()
    .references(() => user.id, { onDelete: 'cascade' }),
  credentialID: text('credential_id').notNull(),
  counter: integer('counter').notNull(),
  deviceType: text('device_type').notNull(),
  backedUp: flag('backed_up').notNull(),
  transports: text('transports'),
  createdAt: at('created_at'),
  aaguid: text('aaguid'),
});

/** Secrets handed out once, kept as SHA-256: a `setup` link makes a passkey, an `ingest` token sends evidence. */
export const secret = sqliteTable('secret', {
  hash: text('hash').primaryKey(),
  kind: text('kind', { enum: ['setup', 'ingest'] }).notNull(),
  name: text('name').notNull(),
  createdAt: at('created_at').notNull(),
  expiresAt: at('expires_at'),
});

// ---- Days ----

export const day = sqliteTable('day', {
  /** YYYY-MM-DD. The work day runs 6 AM to 6 AM. */
  workDate: text('work_date').primaryKey(),
  receivedAt: at('received_at').notNull(),
  /** What couldn't be read, so a hole in the evidence isn't mistaken for free time. */
  warnings: text('warnings', { mode: 'json' }).$type<string[]>().notNull(),
  /** The day is still arriving, and is complete up to here. Null once it has been reviewed. */
  coveredTo: at('covered_to'),
});

export const span = sqliteTable(
  'span',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    workDate: text('work_date').notNull(),
    kind: text('kind', { enum: ['activity', 'place', 'travel'] }).notNull(),
    startAt: at('start_at').notNull(),
    endAt: at('end_at').notNull(),
    label: text('label').notNull(),
    /** The job this activity counts toward. Null: personal, or left off. */
    job: text('job'),
    /** A place where silence is worth asking about. */
    workplace: flag('workplace').notNull().default(false),
  },
  t => [index('span_day').on(t.workDate)],
);

export const line = sqliteTable(
  'line',
  {
    /** Also the entry's id in the timesheet, so sending twice has one effect. */
    id: text('id').primaryKey(),
    opId: text('op_id').notNull(),
    workDate: text('work_date').notNull(),
    job: text('job').notNull(),
    /** From the evidence, or typed over it. Answers to gaps are added on top. */
    hours: real('hours').notNull(),
    note: text('note').notNull(),
    /** Changed by hand: new evidence no longer replaces it. */
    edited: flag('edited').notNull().default(false),
    sentAt: at('sent_at'),
    /** What was last sent. A line that differs from this has a change to send. */
    sentHours: real('sent_hours'),
    sentNote: text('sent_note'),
    /** Why the last send left out this line, or a change to it. */
    problem: text('problem'),
  },
  t => [uniqueIndex('line_day_job').on(t.workDate, t.job)],
);

export const answer = sqliteTable(
  'answer',
  {
    id: text('id').primaryKey(),
    workDate: text('work_date').notNull(),
    startAt: at('start_at').notNull(),
    endAt: at('end_at').notNull(),
    /** Null: not work. */
    job: text('job'),
    hours: real('hours').notNull(),
    note: text('note').notNull(),
    /** It was said ahead of time, so its end is worth asking about. */
    planned: flag('planned').notNull().default(false),
  },
  t => [uniqueIndex('answer_gap').on(t.workDate, t.startAt)],
);

/** What someone wrote about their time, kept as it is until it's sorted into jobs. */
export const jot = sqliteTable(
  'jot',
  {
    id: text('id').primaryKey(),
    workDate: text('work_date').notNull(),
    /** When it was written, which is what "just now" in it means. */
    at: at('at').notNull(),
    text: text('text').notNull(),
    /** Null: still to be sorted. */
    sortedAt: at('sorted_at'),
  },
  t => [index('jot_day').on(t.workDate)],
);

/** What a live day's activities are probably for, by label, because the activity itself keeps being replaced. */
export const sorting = sqliteTable(
  'sorting',
  {
    workDate: text('work_date').notNull(),
    label: text('label').notNull(),
    kind: text('kind', { enum: ['work', 'personal', 'unsure'] }).notNull(),
    job: text('job'),
  },
  t => [primaryKey({ columns: [t.workDate, t.label] })],
);

export const meal = sqliteTable(
  'meal',
  {
    id: text('id').primaryKey(),
    workDate: text('work_date').notNull(),
    at: at('at').notNull(),
    name: text('name').notNull(),
    items: text('items', { mode: 'json' }).$type<{ name: string; calories: number | null }[]>().notNull(),
    /** The whole meal. Null: not known yet. */
    calories: integer('calories'),
    /** Which receipt it came from. Null: entered here. */
    key: text('key').unique(),
    /** Changed here by hand, so the sender no longer can. */
    edited: flag('edited').notNull().default(false),
    deletedAt: at('deleted_at'),
  },
  t => [index('meal_day').on(t.workDate)],
);

export const workout = sqliteTable(
  'workout',
  {
    id: text('id').primaryKey(),
    workDate: text('work_date').notNull(),
    startAt: at('start_at').notNull(),
    endAt: at('end_at').notNull(),
    what: text('what').notNull(),
  },
  t => [index('workout_day').on(t.workDate)],
);

/** A link that shows someone food and workouts, and nothing else. */
export const share = sqliteTable('share', {
  id: text('id').primaryKey(),
  /** SHA-256 of the code in the link. */
  hash: text('hash').notNull().unique(),
  /** Who it's for. Only the owner sees this. */
  name: text('name').notNull(),
  /** Whether it shows restaurant names, which can say where someone was. */
  restaurants: flag('restaurants').notNull(),
  createdAt: at('created_at').notNull(),
  expiresAt: at('expires_at').notNull(),
  openedAt: at('opened_at'),
});

/** The night a day began with, so it can start on the evening before. */
export const sleep = sqliteTable('sleep', {
  workDate: text('work_date').primaryKey(),
  startAt: at('start_at').notNull(),
  endAt: at('end_at').notNull(),
});

/** The same night as something measured it. One saved by hand is used instead. */
export const measuredNight = sqliteTable('measured_night', {
  workDate: text('work_date').primaryKey(),
  startAt: at('start_at').notNull(),
  endAt: at('end_at').notNull(),
  /** What else was measured, in the sender's words. */
  detail: text('detail'),
});

// ---- Calendars ----

/** A calendar account Daybook may read. */
export const calendarAccount = sqliteTable('calendar_account', {
  email: text('email').primaryKey(),
  /** What lets Daybook keep reading, encrypted with `src/seal.ts`. */
  token: text('token').notNull(),
  syncedAt: at('synced_at'),
  /** Why its events may be missing or old. */
  problem: text('problem'),
});

export const calendar = sqliteTable(
  'calendar',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    account: text('account')
      .notNull()
      .references(() => calendarAccount.email, { onDelete: 'cascade' }),
    /** Its id at the source. */
    sourceId: text('source_id').notNull(),
    name: text('name').notNull(),
    /** Only a chosen calendar's events are read. */
    chosen: flag('chosen').notNull().default(false),
  },
  t => [uniqueIndex('calendar_source').on(t.account, t.sourceId)],
);

export const calendarEvent = sqliteTable(
  'calendar_event',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    calendarId: integer('calendar_id')
      .notNull()
      .references(() => calendar.id, { onDelete: 'cascade' }),
    /** The same in every calendar an event is on. */
    uid: text('uid').notNull(),
    /** The work day it starts in. */
    workDate: text('work_date').notNull(),
    startAt: at('start_at').notNull(),
    endAt: at('end_at').notNull(),
    title: text('title').notNull(),
    private: flag('private').notNull(),
  },
  t => [index('calendar_event_day').on(t.workDate), index('calendar_event_start').on(t.calendarId, t.startAt)],
);

/** A copy of what was jotted down in another app, for showing when it was. */
export const capture = sqliteTable(
  'capture',
  {
    /** Its id at the source. */
    id: text('id').primaryKey(),
    workDate: text('work_date').notNull(),
    at: at('at').notNull(),
    kind: text('kind').notNull(),
    text: text('text').notNull(),
    url: text('url').notNull(),
  },
  t => [index('capture_day').on(t.workDate), index('capture_at').on(t.at)],
);

// ---- Nudges ----

/** A browser that shows notifications. */
export const device = sqliteTable('device', {
  endpoint: text('endpoint').primaryKey(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: at('created_at').notNull(),
});

export const nudge = sqliteTable('nudge', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  kind: text('kind', { enum: ['quiet', 'plan', 'event', 'unsent'] }).notNull(),
  /** When the quiet began, when the plan or event ended, or when the oldest unsent day began. */
  about: at('about').notNull(),
  sentAt: at('sent_at').notNull(),
});

/** Things the server makes once and keeps, such as its push keys. */
export const setting = sqliteTable('setting', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});
