import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { schema } from './schema.ts';

export interface DatabaseClient {
  db: NodePgDatabase<typeof schema>;
  pool: Pool;
}

export function createDatabase(connectionString: string, poolMax: number): DatabaseClient {
  const pool = new Pool({
    connectionString,
    max: poolMax,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
  });

  return {
    db: drizzle(pool, { schema }),
    pool,
  };
}
