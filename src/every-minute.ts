import { MINUTE } from './time.ts';

/** Run a job every minute, one at a time. A failure is logged, and the next minute tries again. */
export function everyMinute(what: string, job: () => Promise<unknown>): void {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await job();
    } catch (error) {
      console.error(`${what} failed:`, error);
    } finally {
      running = false;
    }
  }, MINUTE);
}
