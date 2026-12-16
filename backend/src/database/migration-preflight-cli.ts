import { Client } from 'pg';
import { verifyMigrationRole } from './migration-preflight.ts';

const connectionString = process.env.MIGRATION_DATABASE_URL;
if (!connectionString) {
  throw new Error('MIGRATION_DATABASE_URL is required to verify migration database roles.');
}

const client = new Client({ connectionString });
try {
  await client.connect();
  await verifyMigrationRole(client);
} finally {
  await client.end();
}
