/** Optional help with words. Nothing it returns is saved until a person says so. Claude is the one backend. */
export interface FillRequest {
  /** What the person wrote. */
  words: string;
  workDate: string;
  /** Local HH:MM, when the day is today. */
  now: string | null;
  /** What's known about the day, one line each, in order. */
  known: string[];
  /** Jobs by full name, likeliest first. */
  jobs: string[];
}

export interface FillReply {
  /** Times are local HH:MM. A null job is time that wasn't work. */
  blocks: { start: string; end: string; job: string | null; note: string }[];
  /** What it needs to know to do better, if anything. */
  question: string | null;
}

export interface MealRequest {
  words: string;
  /** A JPEG, as base64. */
  photo: string | null;
}

export interface MealReply {
  name: string;
  items: { name: string; calories: number }[];
  /** Local HH:MM, if they said when. */
  time: string | null;
  question: string | null;
}

export interface SortRequest {
  activities: { label: string; minutes: number }[];
  jobs: string[];
  /** How others were sorted lately, newest first. A null job wasn't work. */
  examples: { label: string; job: string | null }[];
}

export type SortReply = { label: string; kind: 'work' | 'personal' | 'unsure'; job: string | null }[];

export interface Assistant {
  sort(request: SortRequest): Promise<SortReply>;
  meal(request: MealRequest): Promise<MealReply>;
  fill(request: FillRequest): Promise<FillReply>;
}

/** It couldn't help, in words for the person. */
export class AssistantError extends Error {}
