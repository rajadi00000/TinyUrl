import type { ApiErrorBody } from '@app/contracts';
import type { ErrorRequestHandler, Request } from 'express';
import { ZodError } from 'zod';
import { DomainError, type ErrorKind } from '../errors.js';
import type { ErrorReporter } from '../observability/errorReporter.js';
import type { WebUi } from './webUi.js';

const STATUS_BY_KIND: Record<ErrorKind, number> = {
  validation: 400,
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  gone: 410,
};

function toHttpError(err: unknown): { status: number; body: ApiErrorBody } {
  if (err instanceof ZodError) {
    return {
      status: 400,
      body: {
        error: {
          code: 'VALIDATION_ERROR',
          message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
          details: err.issues,
        },
      },
    };
  }
  if (err instanceof DomainError) {
    return { status: STATUS_BY_KIND[err.kind], body: { error: { code: err.code, message: err.message } } };
  }
  // Errors raised by Express/body-parser (malformed JSON, payload too large, ...)
  const status = (err as { status?: unknown })?.status;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const { expose, message } = err as { expose?: boolean; message: string };
    return { status, body: { error: { code: 'BAD_REQUEST', message: expose ? message : 'Bad request.' } } };
  }
  return { status: 500, body: { error: { code: 'INTERNAL_ERROR', message: 'Something went wrong. Try again.' } } };
}

function wantsJson(req: Request): boolean {
  return req.path.startsWith('/api/') || !req.accepts('html');
}

export function createErrorHandler(webUi: WebUi, errorReporter: ErrorReporter): ErrorRequestHandler {
  return (err, req, res, _next) => {
    const { status, body } = toHttpError(err);
    if (status >= 500) {
      req.log?.error({ err }, 'unhandled error');
      errorReporter.capture(err, { requestId: req.id, method: req.method, route: req.route?.path });
    }
    if (wantsJson(req)) {
      res.status(status).json(body);
    } else {
      webUi.sendPage(res, status);
    }
  };
}
