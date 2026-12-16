import type { FastifyInstance } from 'fastify';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool } from 'pg';
import type { AppConfig } from '../config/env.ts';
import { createDatabase, type DatabaseClient } from '../database/client.ts';
import type { schema } from '../database/schema.ts';

declare module 'fastify' {
  interface FastifyInstance {
    db: NodePgDatabase<typeof schema>;
    dbPool: Pool;
  }
}

export function registerDatabase(app: FastifyInstance, config: AppConfig, database?: DatabaseClient): void {
  const { db, pool } = database ?? createDatabase(config.DATABASE_URL, config.DATABASE_POOL_MAX);
  app.decorate('db', db);
  app.decorate('dbPool', pool);

  pool.on('error', () => {
    app.log.error({ event: 'postgres_pool_error' }, 'PostgreSQL pool error');
  });

  app.addHook('onClose', async () => {
    await pool.end();
  });
}
