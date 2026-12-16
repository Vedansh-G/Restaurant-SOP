import Fastify, { type FastifyBaseLogger, type FastifyInstance } from 'fastify';
import type { DestinationStream } from 'pino';
import type { AppConfig } from './config/env.ts';
import { createLogger } from './config/logger.ts';
import type { DatabaseClient } from './database/client.ts';
import { registerDatabase } from './plugins/database.ts';
import { registerErrorHandler } from './middleware/error-handler.ts';
import { registerCors } from './middleware/cors.ts';
import { authRoutes, type AuthRouteOptions } from './modules/auth/auth.routes.ts';
import { organizationRoutes } from './modules/organization/organization.routes.ts';
import { healthRoutes } from './modules/health/health.routes.ts';

export interface BuildAppOptions {
  config: AppConfig;
  /** Share an existing pool; the app closes it on shutdown. Created from config when omitted. */
  database?: DatabaseClient;
  databaseHealthCheck?: () => Promise<void>;
  /** Omitted only by tests of the foundation; the server always provides it. */
  auth?: AuthRouteOptions;
  logger?: FastifyBaseLogger;
  logDestination?: DestinationStream;
}

export function buildApp(options: BuildAppOptions): FastifyInstance {
  const logger = options.logger ?? createLogger(options.config, options.logDestination);
  const app = Fastify({ loggerInstance: logger, trustProxy: options.auth?.config.trustProxy ?? false });

  registerDatabase(app, options.config, options.database);
  registerErrorHandler(app);
  if (options.auth) {
    registerCors(app, options.auth.config.allowedOrigins);
    app.register(authRoutes, { prefix: '/api/v1/auth', ...options.auth });
    app.register(organizationRoutes, {
      prefix: '/api/v1',
      authService: options.auth.service,
    });
  }
  app.register(healthRoutes, {
    checkDatabase: options.databaseHealthCheck ?? (async () => {
      await app.dbPool.query('SELECT 1');
    }),
  });

  return app;
}
