import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.ts';
import { ConfigurationError, loadEnvironment } from './config/env.ts';
import { createDatabase } from './database/client.ts';
import { parseAuthEnvironment } from './modules/auth/auth.config.ts';
import { createPostgresRateLimiter } from './modules/auth/auth.rate-limit.ts';
import { createPostgresAuthStore } from './modules/auth/auth.repository.pg.ts';
import { createAuthService } from './modules/auth/auth.service.ts';

async function main(): Promise<void> {
  let app: FastifyInstance | undefined;

  try {
    const config = loadEnvironment();
    const authConfig = parseAuthEnvironment(process.env);
    const database = createDatabase(config.DATABASE_URL, config.DATABASE_POOL_MAX);
    const service = createAuthService({
      config: authConfig,
      store: createPostgresAuthStore(database.pool),
      rateLimiter: createPostgresRateLimiter(database.pool, authConfig.rateLimitKey),
    });
    app = buildApp({ config, database, auth: { config: authConfig, service } });
    await app.listen({ host: config.HOST, port: config.PORT });

    let shuttingDown = false;
    const shutdown = (signal: NodeJS.Signals) => {
      if (shuttingDown) return;
      shuttingDown = true;
      app?.log.info({ signal }, 'Graceful shutdown started');
      void app?.close().catch(() => {
        app?.log.error({ signal }, 'Graceful shutdown failed');
        process.exitCode = 1;
      });
    };

    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
  } catch (error) {
    if (app) {
      app.log.error({ event: 'startup_failure' }, 'Backend failed to start');
      await app.close().catch(() => {
        process.exitCode = 1;
      });
    } else if (error instanceof ConfigurationError) {
      process.stderr.write(`${JSON.stringify({ level: 'error', event: 'invalid_configuration', message: error.message })}\n`);
    } else {
      process.stderr.write(`${JSON.stringify({ level: 'error', event: 'startup_failure', message: 'Backend failed to start.' })}\n`);
    }
    process.exitCode = 1;
  }
}

void main();
