import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';

const TYPE_BASE = 'https://saas-platform.dev/problems/';

/** An error that renders as RFC 9457 application/problem+json. */
export class Problem extends Error {
  constructor(
    readonly status: number,
    readonly slug: string,
    readonly title: string,
    readonly detail?: string,
    readonly errors?: { path: string; message: string }[],
  ) {
    super(detail ?? title);
  }
}

export const badRequest = (detail: string) => new Problem(400, 'bad-request', 'Bad Request', detail);
export const unauthorized = (detail = 'Sign in to continue') =>
  new Problem(401, 'unauthorized', 'Unauthorized', detail);
export const forbidden = (detail: string) => new Problem(403, 'forbidden', 'Forbidden', detail);
export const notFound = (detail: string) => new Problem(404, 'not-found', 'Not Found', detail);
export const conflict = (detail: string) => new Problem(409, 'conflict', 'Conflict', detail);
export const planLimit = (detail: string) => new Problem(402, 'plan-limit-reached', 'Plan Limit Reached', detail);

const send = (reply: FastifyReply, p: Problem) =>
  reply
    .code(p.status)
    .type('application/problem+json')
    .send({
      type: TYPE_BASE + p.slug,
      title: p.title,
      status: p.status,
      ...(p.detail ? { detail: p.detail } : {}),
      ...(p.errors ? { errors: p.errors } : {}),
    });

/** Every error leaves the API in the same shape. Unknown errors never leak internals. */
export const errorHandler = (error: FastifyError, req: FastifyRequest, reply: FastifyReply) => {
  if (error instanceof Problem) return send(reply, error);

  if (hasZodFastifySchemaValidationErrors(error)) {
    return send(
      reply,
      new Problem(
        400,
        'validation-error',
        'Validation Error',
        'The request is invalid',
        error.validation.map((v) => ({
          path: v.instancePath.replace(/^\//, '').replaceAll('/', '.') || error.validationContext || 'body',
          message: v.message ?? 'invalid',
        })),
      ),
    );
  }

  // PostgreSQL constraint violations that represent client mistakes.
  const pgCode = (error as unknown as { code?: string }).code;
  if (pgCode === '23505') return send(reply, conflict('A resource with these values already exists'));
  if (pgCode === '23503')
    return send(
      reply,
      new Problem(
        422,
        'invalid-reference',
        'Invalid Reference',
        'A referenced resource does not exist in this organization',
      ),
    );
  if (pgCode === '22P02') return send(reply, badRequest('Malformed identifier'));

  if (error.statusCode && error.statusCode < 500) {
    return send(reply, new Problem(error.statusCode, 'http-error', error.name || 'Error', error.message));
  }

  req.log.error({ err: error }, 'unhandled error');
  return send(reply, new Problem(500, 'internal', 'Internal Server Error'));
};
