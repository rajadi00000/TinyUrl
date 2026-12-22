/** Sends unexpected (5xx) errors to an error tracker. */
export interface ErrorReporter {
  capture(err: unknown, context?: Record<string, unknown>): void;
  flush(): Promise<void>;
}

const noopReporter: ErrorReporter = { capture: () => {}, flush: async () => {} };

export async function createErrorReporter(dsn: string | undefined, environment: string): Promise<ErrorReporter> {
  if (!dsn) return noopReporter;

  const Sentry = await import('@sentry/node');
  // Error tracking only: tracing is handled by OpenTelemetry (src/instrumentation.ts).
  Sentry.init({ dsn, environment, tracesSampleRate: 0 });

  return {
    capture(err, context) {
      Sentry.captureException(err, context ? { extra: context } : undefined);
    },
    async flush() {
      await Sentry.flush(2_000);
    },
  };
}
