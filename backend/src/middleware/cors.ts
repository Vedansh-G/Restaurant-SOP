import type { FastifyInstance } from 'fastify';

/**
 * Credentialed CORS for an explicit list of origins. A request from any other origin gets no
 * CORS headers at all, so the browser refuses to expose the response to it.
 */
export function registerCors(app: FastifyInstance, allowedOrigins: ReadonlySet<string>): void {
  app.addHook('onRequest', async (request, reply) => {
    reply.header('vary', 'Origin');
    const { origin } = request.headers;
    if (!origin || !allowedOrigins.has(origin)) return;

    reply.header('access-control-allow-origin', origin);
    reply.header('access-control-allow-credentials', 'true');
    reply.header('access-control-expose-headers', 'Retry-After');
    if (request.method === 'OPTIONS' && request.headers['access-control-request-method']) {
      reply.header('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE');
      reply.header('access-control-allow-headers', 'Authorization, Content-Type, X-Client-Type, X-CSRF-Token');
      reply.header('access-control-max-age', '600');
      return reply.code(204).send();
    }
  });
}
