import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { Client } from 'pg';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyMigrationRole } from '../src/database/migration-preflight.ts';

const adminConnectionString = process.env.TEST_PREFLIGHT_ADMIN_URL;
const isolatedClusterConfirmation = process.env.TEST_PREFLIGHT_ISOLATED_CLUSTER;
const applicationRoles = [
  'restaurant_sop_app',
  'restaurant_sop_runtime',
  'restaurant_sop_migrator',
];

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function connectionStringFor(
  baseUrl: URL,
  database: string,
  username?: string,
  password?: string,
): string {
  const url = new URL(baseUrl);
  url.pathname = `/${database}`;
  url.searchParams.delete('options');
  if (username !== undefined) url.username = username;
  if (password !== undefined) url.password = password;
  return url.toString();
}

async function withClient<T>(
  connectionString: string,
  operation: (client: Client) => Promise<T>,
): Promise<T> {
  const client = new Client({ connectionString });
  let connected = false;
  try {
    await client.connect();
    connected = true;
    return await operation(client);
  } finally {
    if (connected) await client.end();
  }
}

async function setRolePassword(client: Client, roleName: string, password: string): Promise<void> {
  const result = await client.query<{ statement: string }>(
    `SELECT format('ALTER ROLE %I PASSWORD %L', $1, $2) AS statement`,
    [roleName, password],
  );
  await client.query(result.rows[0].statement);
}

async function expectPreflightFailure(client: Client, checkName: string): Promise<void> {
  await assert.rejects(
    verifyMigrationRole(client),
    (error: unknown) => error instanceof Error && error.message.includes(checkName),
  );
}

async function configureOwnerTestDatabase(
  adminUrl: URL,
  databaseName: string,
): Promise<void> {
  await withClient(connectionStringFor(adminUrl, 'postgres'), async (client) => {
    await client.query(
      `GRANT CONNECT ON DATABASE ${quoteIdentifier(databaseName)}
       TO restaurant_sop_app, restaurant_sop_runtime, restaurant_sop_migrator`,
    );
    await client.query(
      `REVOKE CREATE ON DATABASE ${quoteIdentifier(databaseName)}
       FROM PUBLIC, restaurant_sop_app, restaurant_sop_runtime`,
    );
    await client.query(
      `GRANT CREATE ON DATABASE ${quoteIdentifier(databaseName)} TO restaurant_sop_migrator`,
    );
  });
  await withClient(connectionStringFor(adminUrl, databaseName), async (client) => {
    await client.query(
      `REVOKE CREATE ON SCHEMA public
       FROM PUBLIC, restaurant_sop_app, restaurant_sop_runtime`,
    );
    await client.query(
      `GRANT USAGE ON SCHEMA public
       TO restaurant_sop_app, restaurant_sop_runtime, restaurant_sop_migrator`,
    );
    await client.query(
      'GRANT CREATE ON SCHEMA public TO restaurant_sop_migrator',
    );
  });
}

test('migration preflight rejects PostgreSQL role, ownership, identity and schema privilege misconfigurations', {
  skip: !adminConnectionString,
}, async () => {
  if (!adminConnectionString) return;

  const adminUrl = new URL(adminConnectionString);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(adminUrl.hostname)) {
    throw new Error('TEST_PREFLIGHT_ADMIN_URL must point to a local disposable PostgreSQL cluster.');
  }
  if (decodeURIComponent(adminUrl.pathname.replace(/^\/+/, '')).toLowerCase() !== 'postgres') {
    throw new Error('TEST_PREFLIGHT_ADMIN_URL must connect to the cluster maintenance database "postgres".');
  }
  if (isolatedClusterConfirmation !== 'true') {
    throw new Error('Set TEST_PREFLIGHT_ISOLATED_CLUSTER=true only for the dedicated disposable local test cluster.');
  }

  const suffix = randomUUID().replaceAll('-', '');
  const normalDatabase = `sop_preflight_${suffix}`;
  const ownerDatabase = `sop_preflight_owner_${suffix}`;
  const membershipRole = `sop_preflight_member_${suffix}`;
  const databaseNames: string[] = [];
  let helperRoleCreated = false;
  let applicationRolesMayExist = false;
  let rootClient: Client | undefined;
  let rootConnected = false;
  let testFailure: unknown;

  const rolesSql = await readFile(
    fileURLToPath(new URL('../drizzle/roles.sql', import.meta.url)),
    'utf8',
  );

  try {
    rootClient = new Client({ connectionString: adminConnectionString });
    await rootClient.connect();
    rootConnected = true;

    const administrator = await rootClient.query<{
      current_user: string;
      session_user: string;
      is_superuser: boolean;
    }>(
      `SELECT current_user, session_user, role.rolsuper AS is_superuser
       FROM pg_roles AS role
       WHERE role.rolname = current_user`,
    );
    assert.equal(administrator.rows.length, 1);
    assert.equal(administrator.rows[0].current_user, administrator.rows[0].session_user);
    assert.equal(administrator.rows[0].is_superuser, true, 'Test setup requires a local superuser connection.');
    assert.equal(await rootClient.query('SELECT current_database() AS name').then((r) => r.rows[0].name), 'postgres');

    const existingDatabases = await rootClient.query<{ datname: string }>(
      `SELECT datname
       FROM pg_database
       WHERE NOT datistemplate AND datname <> 'postgres'
       ORDER BY datname`,
    );
    assert.deepEqual(
      existingDatabases.rows.map(({ datname }) => datname),
      [],
      'Refusing to use a cluster that already contains non-template databases.',
    );
    const existingCustomRoles = await rootClient.query<{ rolname: string }>(
      `SELECT rolname
       FROM pg_roles
       WHERE left(rolname, 3) <> 'pg_'
         AND rolname NOT IN ('postgres', current_user)
       ORDER BY rolname`,
    );
    assert.deepEqual(
      existingCustomRoles.rows.map(({ rolname }) => rolname),
      [],
      'Refusing to use a cluster that already contains other custom roles.',
    );
    const roleCollisions = await rootClient.query<{ rolname: string }>(
      'SELECT rolname FROM pg_roles WHERE rolname = ANY($1::text[]) ORDER BY rolname',
      [applicationRoles],
    );
    assert.deepEqual(
      roleCollisions.rows.map(({ rolname }) => rolname),
      [],
      'Refusing to modify pre-existing Restaurant SOP roles.',
    );
    const databaseCollisions = await rootClient.query<{ datname: string }>(
      'SELECT datname FROM pg_database WHERE datname::text = ANY($1::text[])',
      [[normalDatabase, ownerDatabase]],
    );
    assert.deepEqual(databaseCollisions.rows, [], 'Refusing to use colliding test database names.');

    await rootClient.query(`CREATE DATABASE ${quoteIdentifier(normalDatabase)}`);
    databaseNames.push(normalDatabase);

    applicationRolesMayExist = true;
    await withClient(connectionStringFor(adminUrl, normalDatabase), async (client) => {
      await client.query('BEGIN');
      try {
        await client.query(rolesSql);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    });

    const helperRoleCollision = await rootClient.query(
      'SELECT 1 FROM pg_roles WHERE rolname = $1',
      [membershipRole],
    );
    assert.equal(helperRoleCollision.rowCount, 0, 'Refusing to modify a pre-existing helper role.');
    await rootClient.query(
      `CREATE ROLE ${quoteIdentifier(membershipRole)}
       NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
    );
    helperRoleCreated = true;

    const migrationPassword = randomBytes(32).toString('base64url');
    await withClient(connectionStringFor(adminUrl, normalDatabase), async (client) => {
      await setRolePassword(client, 'restaurant_sop_migrator', migrationPassword);
    });
    const migratorUrl = connectionStringFor(
      adminUrl,
      normalDatabase,
      'restaurant_sop_migrator',
      migrationPassword,
    );

    await withClient(migratorUrl, async (client) => {
      await verifyMigrationRole(client);
    });

    await withClient(connectionStringFor(adminUrl, normalDatabase), async (client) => {
      await client.query('SET ROLE restaurant_sop_migrator');
      await expectPreflightFailure(client, 'authenticated_as_migrator');
      await client.query('RESET ROLE');
    });

    await rootClient.query(
      `GRANT ${quoteIdentifier(membershipRole)} TO restaurant_sop_migrator`,
    );
    try {
      await withClient(migratorUrl, async (client) => {
        await expectPreflightFailure(client, 'migrator_has_no_inherited_roles');
      });
    } finally {
      await rootClient.query(
        `REVOKE ${quoteIdentifier(membershipRole)} FROM restaurant_sop_migrator`,
      );
    }

    await rootClient.query(
      `GRANT restaurant_sop_migrator TO ${quoteIdentifier(membershipRole)}`,
    );
    try {
      await withClient(migratorUrl, async (client) => {
        await expectPreflightFailure(client, 'migrator_has_no_unapproved_members');
      });
    } finally {
      await rootClient.query(
        `REVOKE restaurant_sop_migrator FROM ${quoteIdentifier(membershipRole)}`,
      );
    }

    await withClient(connectionStringFor(adminUrl, normalDatabase), async (client) => {
      await client.query(
        'REVOKE USAGE ON SCHEMA public FROM PUBLIC, restaurant_sop_migrator',
      );
    });
    try {
      await withClient(migratorUrl, async (client) => {
        await expectPreflightFailure(client, 'migrator_can_use_public_schema');
      });
    } finally {
      await withClient(connectionStringFor(adminUrl, normalDatabase), async (client) => {
        await client.query('GRANT USAGE ON SCHEMA public TO restaurant_sop_migrator');
      });
    }

    await withClient(connectionStringFor(adminUrl, normalDatabase), async (client) => {
      await client.query(
        'REVOKE CREATE ON SCHEMA public FROM PUBLIC, restaurant_sop_migrator',
      );
    });
    try {
      await withClient(migratorUrl, async (client) => {
        await expectPreflightFailure(client, 'migrator_can_create_public_schema');
      });
    } finally {
      await withClient(connectionStringFor(adminUrl, normalDatabase), async (client) => {
        await client.query('GRANT CREATE ON SCHEMA public TO restaurant_sop_migrator');
      });
    }

    await rootClient.query(
      `CREATE DATABASE ${quoteIdentifier(ownerDatabase)} OWNER ${quoteIdentifier(membershipRole)}`,
    );
    databaseNames.push(ownerDatabase);
    await configureOwnerTestDatabase(adminUrl, ownerDatabase);
    const ownerDatabaseUrl = connectionStringFor(
      adminUrl,
      ownerDatabase,
      'restaurant_sop_migrator',
      migrationPassword,
    );
    await rootClient.query(
      `GRANT ${quoteIdentifier(membershipRole)} TO restaurant_sop_migrator`,
    );
    try {
      await withClient(ownerDatabaseUrl, async (client) => {
        await expectPreflightFailure(client, 'migrator_cannot_assume_database_owner');
      });
    } finally {
      await rootClient.query(
        `REVOKE ${quoteIdentifier(membershipRole)} FROM restaurant_sop_migrator`,
      );
    }

    await rootClient.query(
      `ALTER DATABASE ${quoteIdentifier(normalDatabase)} OWNER TO restaurant_sop_migrator`,
    );
    await withClient(migratorUrl, async (client) => {
      await expectPreflightFailure(client, 'migrator_cannot_own_database');
    });
  } catch (error) {
    testFailure = error;
  }

  const cleanupErrors: string[] = [];
  const attemptCleanup = async (description: string, operation: () => Promise<unknown>) => {
    try {
      await operation();
    } catch (error) {
      cleanupErrors.push(`${description}: ${error instanceof Error ? error.message : 'unknown error'}`);
    }
  };

  if (rootConnected && rootClient) {
    for (const databaseName of [...databaseNames].reverse()) {
      await attemptCleanup(
        `drop test database ${databaseName}`,
        () => rootClient!.query(`DROP DATABASE ${quoteIdentifier(databaseName)}`),
      );
    }

    if (helperRoleCreated) {
      await attemptCleanup(
        `revoke helper membership ${membershipRole}`,
        () => rootClient!.query(
          `REVOKE ${quoteIdentifier(membershipRole)} FROM restaurant_sop_migrator`,
        ),
      );
      await attemptCleanup(
        `revoke migrator membership from ${membershipRole}`,
        () => rootClient!.query(
          `REVOKE restaurant_sop_migrator FROM ${quoteIdentifier(membershipRole)}`,
        ),
      );
      await attemptCleanup(
        `drop helper role ${membershipRole}`,
        () => rootClient!.query(`DROP ROLE ${quoteIdentifier(membershipRole)}`),
      );
    }

    if (applicationRolesMayExist) {
      await attemptCleanup(
        'revoke application-role membership',
        () => rootClient!.query(
          'REVOKE restaurant_sop_app FROM restaurant_sop_runtime',
        ),
      );
      await attemptCleanup(
        'drop runtime role',
        () => rootClient!.query('DROP ROLE IF EXISTS restaurant_sop_runtime'),
      );
      await attemptCleanup(
        'drop application group role',
        () => rootClient!.query('DROP ROLE IF EXISTS restaurant_sop_app'),
      );
      await attemptCleanup(
        'drop migrator role',
        () => rootClient!.query('DROP ROLE IF EXISTS restaurant_sop_migrator'),
      );
    }
    await attemptCleanup('close test administrator connection', () => rootClient!.end());
  }

  if (testFailure && cleanupErrors.length > 0) {
    throw new AggregateError([testFailure, ...cleanupErrors], 'Preflight test failed and cleanup was incomplete.');
  }
  if (testFailure) throw testFailure;
  if (cleanupErrors.length > 0) {
    throw new AggregateError(cleanupErrors, 'Preflight test cleanup was incomplete.');
  }
});
