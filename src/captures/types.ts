/** Where captures come from: thoughts jotted down through the day, read-only. idea-du-jour is the one backend. */
export interface SourceCapture {
  id: string;
  at: number;
  /** What it was filed as, such as "idea" or "task". */
  kind: string;
  /** Its title, or how it begins. */
  text: string;
  /** Where it opens. */
  url: string;
}

export interface CaptureSource {
  /** Captures made since a moment. `from` is later than asked for when there were too many to send. */
  since(from: number): Promise<{ from: number; captures: SourceCapture[] }>;
}
