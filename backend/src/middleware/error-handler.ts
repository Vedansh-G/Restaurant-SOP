import { ZodError } from 'zod';
import type { FastifyError, FastifyInstance } from 'fastify';
import { RateLimitedError } from '../modules/auth/auth.rate-limit.ts';
import { AppError } from '../shared/errors/app-error.ts';

// Client mistakes that Fastify detects before a handler runs. Fixed messages: parser errors can quote the body.
const CLIENT_ERRORS: Record<number, { code: string; message: string }> = {
  400: { code: 'INVALID_REQUEST', message: 'The request could not be read.' },
  413: { code: 'PAYLOAD_TOO_LARGE', message: 'The request is too large.' },
  415: { code: 'UNSUPPORTED_MEDIA_TYPE', message: 'This content type is not supported.' },
};

export function registerErrorHandler(app: FastifyInstance): void {
  app.setErrorHandler((error: FastifyError, request, reply) => {
    if (error instanceof AppError) {
      if (error instanceof RateLimitedError) reply.header('retry-after', String(error.retryAfterSeconds));
      return reply.code(error.statusCode).send({
        error: { code: error.code, message: error.message },
        requestId: request.id,
      });
    }

    if (error instanceof ZodError || error.validation) {
      return reply.code(400).send({
        error: { code: 'VALIDATION_ERROR', message: 'Request validation failed.' },
        requestId: request.id,
      });
    }

    const clientError = error.code?.startsWith('FST_') && error.statusCode ? CLIENT_ERRORS[error.statusCode] : undefined;
    if (clientError && error.statusCode) {
      return reply.code(error.statusCode).send({ error: clientError, requestId: request.id });
    }

    // Name and code only: messages and causes from drivers can contain query parameters.
    request.log.error({ requestId: request.id, errorName: error.name, errorCode: error.code }, 'Unhandled request error');
    return reply.code(500).send({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred.' },
      requestId: request.id,
    });
  });
}
