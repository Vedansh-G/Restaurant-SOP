import type { FastifyPluginAsync } from 'fastify';
import type { AuthConfig } from './auth.config.ts';
import { createAuthController } from './auth.controller.ts';
import type { AuthService } from './auth.service.ts';

export interface AuthRouteOptions {
  config: AuthConfig;
  service: AuthService;
}

/** Auth payloads are a few short strings; nothing legitimate comes near this. */
const BODY_LIMIT = 16 * 1024;

export const authRoutes: FastifyPluginAsync<AuthRouteOptions> = async (app, options) => {
  const controller = createAuthController(options.config, options.service);
  const withBody = { bodyLimit: BODY_LIMIT };

  app.addHook('onRequest', async (_request, reply) => {
    reply.header('cache-control', 'no-store');
  });

  app.post('/worker/login', withBody, controller.workerLogin);
  app.post('/management/login', withBody, controller.managementLogin);
  app.get('/csrf', controller.csrf);
  app.post('/refresh', withBody, controller.refresh);
  app.post('/logout', withBody, controller.logout);
  app.get('/me', controller.me);
  app.post('/password/change', withBody, controller.changePassword);
  app.post('/password/reset/request', withBody, controller.requestPasswordReset);
  app.post('/password/reset/complete', withBody, controller.completePasswordReset);
  app.post('/setup/complete', withBody, controller.completeAccountSetup);
};
