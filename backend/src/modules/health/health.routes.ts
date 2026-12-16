import type { FastifyPluginAsync } from 'fastify';
import { AppError } from '../../shared/errors/app-error.ts';

export interface HealthRouteOptions {
  checkDatabase: () => Promise<void>;
}

export const healthRoutes: FastifyPluginAsync<HealthRouteOptions> = async (app, options) => {
  app.get('/health', async () => ({ status: 'ok' }));

  app.get('/ready', async () => {
    try {
      await options.checkDatabase();
      return { status: 'ready' };
    } catch {
      throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Service is not ready.');
    }
  });
};
