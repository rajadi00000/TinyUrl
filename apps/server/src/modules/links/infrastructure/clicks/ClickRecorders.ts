import type { Logger } from '../../../../core/observability/logger.js';
import type { ClickCount, ClickRecorder, ShortUrlRepository } from '../../application/ports.js';
import { toDay } from '../../domain/ShortUrl.js';

/** Writes every click straight to the database. Simple; fine for low traffic and tests. */
export class DirectClickRecorder implements ClickRecorder {
  constructor(
    private readonly repository: ShortUrlRepository,
    private readonly logger: Logger,
  ) {}

  async record(code: string, at: Date): Promise<void> {
    try {
      await this.repository.addClicks([{ code, day: toDay(at), count: 1 }]);
    } catch (err) {
      // A failed count must never fail the redirect.
      this.logger.warn({ err, code }, 'failed to record click');
    }
  }

  async flush(): Promise<void> {}
}

/**
 * Counts clicks in memory and writes them in batches, turning N row updates per hot link into one.
 * Per-instance buffers are safe with many instances because writes are additive.
 * Trade-off: a crash loses at most one flush interval of counts.
 */
export class BufferedClickRecorder implements ClickRecorder {
  private pending = new Map<string, ClickCount>();
  private flushing: Promise<void> | undefined;

  constructor(
    private readonly repository: ShortUrlRepository,
    private readonly logger: Logger,
    private readonly maxPendingKeys = 10_000,
  ) {}

  record(code: string, at: Date): void {
    const day = toDay(at);
    const key = `${code}\u0000${day}`;
    const entry = this.pending.get(key);
    if (entry) entry.count++;
    else this.pending.set(key, { code, day, count: 1 });
    if (this.pending.size >= this.maxPendingKeys) void this.flush();
  }

  flush(): Promise<void> {
    this.flushing ??= this.write().finally(() => {
      this.flushing = undefined;
    });
    return this.flushing;
  }

  private async write(): Promise<void> {
    if (this.pending.size === 0) return;
    const batch = this.pending;
    this.pending = new Map();
    try {
      await this.repository.addClicks([...batch.values()]);
    } catch (err) {
      this.logger.error({ err, keys: batch.size }, 'failed to flush clicks; will retry');
      for (const [key, entry] of batch) {
        const current = this.pending.get(key);
        if (current) current.count += entry.count;
        else this.pending.set(key, entry);
      }
    }
  }
}
