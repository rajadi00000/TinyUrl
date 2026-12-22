import type { Logger } from './observability/logger.js';

/** Runs `task` every `intervalMs` without overlapping runs. Returns a stop function. */
export function every(name: string, intervalMs: number, task: () => Promise<unknown>, logger: Logger): () => void {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await task();
    } catch (err) {
      logger.error({ err, task: name }, 'scheduled task failed');
    } finally {
      running = false;
    }
  }, intervalMs);
  timer.unref();
  return () => clearInterval(timer);
}
