import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from 'pg';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { verifyMigrationRole } from '../src/database/migration-preflight.ts';
import {
  createOpaqueToken,
  createRateLimitKeyDigest,
  hashOpaqueToken,
} from '../src/modules/auth/auth.crypto.ts';
import { claimPasswordResetToken } from '../src/modules/auth/auth.repository.ts';

const testDatabaseUrl = process.env.TEST_DATABASE_URL;
const testRuntimeDatabaseUrl = process.env.TEST_RUNTIME_DATABASE_URL;

function hasSqlState(error: unknown, state: string): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === state;
}

async function expectSqlState(
  query: Promise<unknown>,
  state: string,
): Promise<void> {
  await assert.rejects(query, (error: unknown) => hasSqlState(error, state));
}

test('authentication migration enforces tenant, role, token-history and expiry protections', {
  skip: !testDatabaseUrl,
}, async () => {
  if (!testDatabaseUrl) return;

  if (!testRuntimeDatabaseUrl) {
    throw new Error('TEST_RUNTIME_DATABASE_URL is required when running PostgreSQL integration tests.');
  }

  for (const [variableName, connectionString] of [
    ['TEST_DATABASE_URL', testDatabaseUrl],
    ['TEST_RUNTIME_DATABASE_URL', testRuntimeDatabaseUrl],
  ]) {
    const databaseUri = new URL(connectionString);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(databaseUri.hostname)) {
      throw new Error(`${variableName} must point to a local PostgreSQL test target.`);
    }
    const databaseName = decodeURIComponent(databaseUri.pathname.replace(/^\/+/, ''));
    const port = databaseUri.port || '5432';
    const isApprovedTarget = (databaseName === 'restaurant_sop' && port === '5432')
      || (databaseName === 'restaurant_sop_test' && databaseUri.port !== '' && port !== '5432');
    if (!isApprovedTarget || databaseUri.search || databaseUri.hash) {
      throw new Error(`${variableName} must point to restaurant_sop on port 5432 or restaurant_sop_test on an explicit non-5432 port.`);
    }
  }

  const client = new Client({ connectionString: testDatabaseUrl });
  const runtimeClient = new Client({ connectionString: testRuntimeDatabaseUrl });
  const schemaName = `auth_test_${randomUUID().replace(/-/g, '')}`;
  let schemaCreated = false;
  let runtimeConnected = false;
  let transactionOpen = false;

  try {
    await client.connect();
    await verifyMigrationRole(client);
    const migrationUser = await client.query<{
      current_user: string;
      session_user: string;
    }>('SELECT current_user, session_user');
    assert.deepEqual(migrationUser.rows[0], {
      current_user: 'restaurant_sop_migrator',
      session_user: 'restaurant_sop_migrator',
    });

    await client.query(`CREATE SCHEMA "${schemaName}"`);
    schemaCreated = true;
    await client.query(`GRANT USAGE ON SCHEMA "${schemaName}" TO restaurant_sop_app`);
    await client.query(`SET search_path TO "${schemaName}"`);

    const migrationsDirectory = fileURLToPath(new URL('../drizzle/', import.meta.url));
    const migrationFiles = (await readdir(migrationsDirectory))
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .sort();
    assert.ok(migrationFiles.length > 0, 'Generate the authentication migration before running integration tests.');
    for (const migrationFile of migrationFiles) {
      const migrationSql = await readFile(join(migrationsDirectory, migrationFile), 'utf8');
      await client.query(migrationSql.replaceAll('"public".', `"${schemaName}".`));
    }

    await runtimeClient.connect();
    runtimeConnected = true;
    await runtimeClient.query(`SET search_path TO "${schemaName}"`);
    const runtimeUser = await runtimeClient.query<{
      current_user: string;
      session_user: string;
    }>('SELECT current_user, session_user');
    assert.deepEqual(runtimeUser.rows[0], {
      current_user: 'restaurant_sop_runtime',
      session_user: 'restaurant_sop_runtime',
    });

    await expectSqlState(runtimeClient.query('SET ROLE restaurant_sop_migrator'), '42501');
    await expectSqlState(
      runtimeClient.query("SET SESSION session_replication_role = 'replica'"),
      '42501',
    );
    await expectSqlState(
      runtimeClient.query('TRUNCATE refresh_token_records'),
      '42501',
    );
    await expectSqlState(
      runtimeClient.query('ALTER TABLE refresh_token_records DISABLE TRIGGER refresh_token_record_delete_guard'),
      '42501',
    );
    await expectSqlState(
      runtimeClient.query('ALTER TABLE auth_sessions DISABLE TRIGGER auth_session_absolute_expiry_guard'),
      '42501',
    );
    await expectSqlState(
      runtimeClient.query('DROP TRIGGER refresh_token_record_delete_guard ON refresh_token_records'),
      '42501',
    );
    await expectSqlState(
      runtimeClient.query('DROP FUNCTION protect_refresh_token_record_delete()'),
      '42501',
    );
    await expectSqlState(
      runtimeClient.query(
        `CREATE TRIGGER runtime_bypass_attempt
         BEFORE DELETE ON refresh_token_records
         FOR EACH ROW EXECUTE FUNCTION protect_refresh_token_record_delete()`,
      ),
      '42501',
    );
    await expectSqlState(runtimeClient.query('DROP TABLE refresh_token_records'), '42501');
    await expectSqlState(runtimeClient.query('TRUNCATE auth_sessions'), '42501');

    const applicationRolePrivileges = await client.query<{
      app_role_is_login: boolean;
      app_role_is_superuser: boolean;
      app_role_can_create_database: boolean;
      app_role_can_create_roles: boolean;
      app_role_can_replicate: boolean;
      app_role_can_bypass_rls: boolean;
      app_role_has_other_memberships: boolean;
      runtime_is_superuser: boolean;
      runtime_can_create_database: boolean;
      runtime_can_create_roles: boolean;
      runtime_can_replicate: boolean;
      runtime_can_bypass_rls: boolean;
      runtime_has_unapproved_memberships: boolean;
      runtime_can_assume_migrator: boolean;
      runtime_is_database_owner: boolean;
      runtime_can_assume_database_owner: boolean;
      runtime_can_use_schema: boolean;
      runtime_can_create_schema: boolean;
      runtime_can_create_database_schema: boolean;
      runtime_can_select_refresh_tokens: boolean;
      runtime_can_insert_refresh_tokens: boolean;
      runtime_can_update_refresh_tokens: boolean;
      runtime_can_delete_refresh_tokens: boolean;
      runtime_can_truncate_refresh_tokens: boolean;
      runtime_can_truncate_sessions: boolean;
      runtime_can_create_refresh_triggers: boolean;
      runtime_can_create_session_triggers: boolean;
      runtime_can_reference_refresh_tokens: boolean;
    }>(
      `SELECT
         app_role.rolcanlogin AS app_role_is_login,
         app_role.rolsuper AS app_role_is_superuser,
         app_role.rolcreatedb AS app_role_can_create_database,
         app_role.rolcreaterole AS app_role_can_create_roles,
         app_role.rolreplication AS app_role_can_replicate,
         app_role.rolbypassrls AS app_role_can_bypass_rls,
         EXISTS (
           SELECT 1
           FROM pg_roles AS inherited_role
           WHERE inherited_role.oid <> app_role.oid
             AND pg_has_role(app_role.oid, inherited_role.oid, 'MEMBER')
         ) AS app_role_has_other_memberships,
         runtime.rolsuper AS runtime_is_superuser,
         runtime.rolcreatedb AS runtime_can_create_database,
         runtime.rolcreaterole AS runtime_can_create_roles,
         runtime.rolreplication AS runtime_can_replicate,
         runtime.rolbypassrls AS runtime_can_bypass_rls,
         EXISTS (
           SELECT 1
           FROM pg_roles AS inherited_role
           WHERE inherited_role.oid <> runtime.oid
             AND inherited_role.oid <> app_role.oid
             AND pg_has_role(runtime.oid, inherited_role.oid, 'MEMBER')
         ) AS runtime_has_unapproved_memberships,
         pg_has_role(runtime.oid, migrator.oid, 'MEMBER') AS runtime_can_assume_migrator,
         db_entry.datdba = runtime.oid AS runtime_is_database_owner,
         pg_has_role(runtime.oid, db_entry.datdba, 'MEMBER') AS runtime_can_assume_database_owner,
         has_schema_privilege(runtime.oid, $1, 'USAGE') AS runtime_can_use_schema,
         has_schema_privilege(runtime.oid, $1, 'CREATE') AS runtime_can_create_schema,
         has_database_privilege(runtime.oid, current_database(), 'CREATE') AS runtime_can_create_database_schema,
         has_table_privilege(runtime.oid, to_regclass($2), 'SELECT') AS runtime_can_select_refresh_tokens,
         has_table_privilege(runtime.oid, to_regclass($2), 'INSERT') AS runtime_can_insert_refresh_tokens,
         has_table_privilege(runtime.oid, to_regclass($2), 'UPDATE') AS runtime_can_update_refresh_tokens,
         has_table_privilege(runtime.oid, to_regclass($2), 'DELETE') AS runtime_can_delete_refresh_tokens,
         has_table_privilege(runtime.oid, to_regclass($2), 'TRUNCATE') AS runtime_can_truncate_refresh_tokens,
         has_table_privilege(runtime.oid, to_regclass($2), 'TRIGGER') AS runtime_can_create_refresh_triggers,
         has_table_privilege(runtime.oid, to_regclass($3), 'TRUNCATE') AS runtime_can_truncate_sessions,
         has_table_privilege(runtime.oid, to_regclass($3), 'TRIGGER') AS runtime_can_create_session_triggers,
         has_table_privilege(runtime.oid, to_regclass($2), 'REFERENCES') AS runtime_can_reference_refresh_tokens
       FROM pg_roles AS app_role
       CROSS JOIN pg_roles AS runtime
       CROSS JOIN pg_roles AS migrator
       CROSS JOIN pg_database AS db_entry
       WHERE app_role.rolname = 'restaurant_sop_app'
         AND runtime.rolname = 'restaurant_sop_runtime'
         AND migrator.rolname = 'restaurant_sop_migrator'
         AND db_entry.datname = current_database()`,
      [schemaName, `${schemaName}.refresh_token_records`, `${schemaName}.auth_sessions`],
    );
    assert.equal(applicationRolePrivileges.rows.length, 1, 'Run drizzle/roles.sql before the integration test.');
    assert.deepEqual(applicationRolePrivileges.rows[0], {
      app_role_is_login: false,
      app_role_is_superuser: false,
      app_role_can_create_database: false,
      app_role_can_create_roles: false,
      app_role_can_replicate: false,
      app_role_can_bypass_rls: false,
      app_role_has_other_memberships: false,
      runtime_is_superuser: false,
      runtime_can_create_database: false,
      runtime_can_create_roles: false,
      runtime_can_replicate: false,
      runtime_can_bypass_rls: false,
      runtime_has_unapproved_memberships: false,
      runtime_can_assume_migrator: false,
      runtime_is_database_owner: false,
      runtime_can_assume_database_owner: false,
      runtime_can_use_schema: true,
      runtime_can_create_schema: false,
      runtime_can_create_database_schema: false,
      runtime_can_select_refresh_tokens: true,
      runtime_can_insert_refresh_tokens: true,
      runtime_can_update_refresh_tokens: true,
      runtime_can_delete_refresh_tokens: true,
      runtime_can_truncate_refresh_tokens: false,
      runtime_can_truncate_sessions: false,
      runtime_can_create_refresh_triggers: false,
      runtime_can_create_session_triggers: false,
      runtime_can_reference_refresh_tokens: false,
    });

    const tableOwner = await client.query<{
      owner_name: string;
      runtime_can_assume_owner: boolean;
    }>(
      `SELECT owner.rolname AS owner_name,
              pg_has_role(runtime.oid, owner.oid, 'MEMBER') AS runtime_can_assume_owner
       FROM pg_class AS relation
       INNER JOIN pg_namespace AS namespace ON namespace.oid = relation.relnamespace
       INNER JOIN pg_roles AS owner ON owner.oid = relation.relowner
       CROSS JOIN pg_roles AS runtime
       WHERE namespace.nspname = $1
         AND relation.relname = 'refresh_token_records'
         AND runtime.rolname = 'restaurant_sop_runtime'`,
      [schemaName],
    );
    assert.equal(tableOwner.rows.length, 1);
    assert.equal(tableOwner.rows[0].owner_name, 'restaurant_sop_migrator');
    assert.equal(tableOwner.rows[0].runtime_can_assume_owner, false);

    const alwaysEnabledTriggers = await client.query<{ tgname: string }>(
      `SELECT trigger_entry.tgname
       FROM pg_trigger AS trigger_entry
       INNER JOIN pg_class AS relation_entry ON relation_entry.oid = trigger_entry.tgrelid
       INNER JOIN pg_namespace AS namespace_entry ON namespace_entry.oid = relation_entry.relnamespace
       WHERE namespace_entry.nspname = $1
         AND trigger_entry.tgname = ANY($2::text[])
         AND trigger_entry.tgenabled = 'A'
         AND NOT trigger_entry.tgisinternal
       ORDER BY trigger_entry.tgname`,
      [
        schemaName,
        [
          'refresh_token_record_update_guard',
          'refresh_token_record_delete_guard',
          'refresh_token_record_truncate_guard',
          'auth_session_absolute_expiry_guard',
        ],
      ],
    );
    assert.deepEqual(alwaysEnabledTriggers.rows.map(({ tgname }) => tgname), [
      'auth_session_absolute_expiry_guard',
      'refresh_token_record_delete_guard',
      'refresh_token_record_truncate_guard',
      'refresh_token_record_update_guard',
    ]);
    const organizationA = randomUUID();
    const organizationB = randomUUID();
    const userA = randomUUID();
    const userB = randomUUID();
    await client.query(
      'INSERT INTO organizations (id) VALUES ($1), ($2)',
      [organizationA, organizationB],
    );
    await client.query(
      `INSERT INTO users (id, organization_id, display_name, role)
       VALUES ($1, $2, 'Owner A', 'OWNER'), ($3, $4, 'Worker B', 'WORKER')`,
      [userA, organizationA, userB, organizationB],
    );

    await expectSqlState(
      client.query(
        `INSERT INTO users (id, organization_id, role)
         VALUES ($1, $2, 'OWNER')`,
        [randomUUID(), organizationA],
      ),
      '23502',
    );

    await client.query(
      `INSERT INTO user_login_identifiers (organization_id, user_id, type, normalized_identifier)
       VALUES ($1, $2, 'EMAIL', 'owner@example.com')`,
      [organizationA, userA],
    );
    await expectSqlState(
      client.query(
        `INSERT INTO user_login_identifiers (organization_id, user_id, type, normalized_identifier)
         VALUES ($1, $2, 'EMPLOYEE_ID', 'owner@example.com')`,
        [organizationB, userB],
      ),
      '23505',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO user_login_identifiers (organization_id, user_id, type, normalized_identifier)
         VALUES ($1, $2, 'EMAIL', 'Owner@Example.com')`,
        [organizationB, userB],
      ),
      '23514',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO user_login_identifiers (organization_id, user_id, type, normalized_identifier)
         VALUES ($1, $2, 'EMAIL', $3)`,
        [organizationB, userB, '\towner-b@example.com'],
      ),
      '23514',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO user_login_identifiers (organization_id, user_id, type, normalized_identifier)
         VALUES ($1, $2, 'EMAIL', $3)`,
        [organizationB, userB, '\u00a0owner-b@example.com\u00a0'],
      ),
      '23514',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO user_login_identifiers (organization_id, user_id, type, normalized_identifier)
         VALUES ($1, $2, 'EMAIL', 'cross-tenant@example.com')`,
        [organizationA, userB],
      ),
      '23503',
    );

    const sessionA = randomUUID();
    const familyA = randomUUID();
    const sessionB = randomUUID();
    const familyB = randomUUID();
    const insertSession = async (
      id: string,
      familyId: string,
      organizationId: string,
      userId: string,
      clientType: 'MANAGEMENT' | 'WORKER',
      idleInterval: string,
      absoluteInterval: string,
    ) =>
      client.query(
        `INSERT INTO auth_sessions (
           id, organization_id, user_id, client_type, refresh_family_id,
           created_at, last_activity_at, idle_expires_at, absolute_expires_at
         )
         VALUES (
           $1, $2, $3, $4, $5, now(), now(),
           now() + $6::interval, now() + $7::interval
         )`,
        [id, organizationId, userId, clientType, familyId, idleInterval, absoluteInterval],
      );

    await insertSession(sessionA, familyA, organizationA, userA, 'MANAGEMENT', '12 hours', '7 days');
    await insertSession(sessionB, familyB, organizationB, userB, 'WORKER', '7 days', '30 days');
    await expectSqlState(
      runtimeClient.query(
        `UPDATE auth_sessions
         SET absolute_expires_at = absolute_expires_at - interval '1 hour'
         WHERE id = $1`,
        [sessionA],
      ),
      '23514',
    );
    await expectSqlState(
      insertSession(randomUUID(), familyA, organizationA, userA, 'MANAGEMENT', '12 hours', '7 days'),
      '23505',
    );
    await expectSqlState(
      insertSession(randomUUID(), randomUUID(), organizationA, userA, 'MANAGEMENT', '13 hours', '7 days'),
      '23514',
    );
    await expectSqlState(
      insertSession(randomUUID(), randomUUID(), organizationA, userA, 'MANAGEMENT', '12 hours', '8 days'),
      '23514',
    );
    await expectSqlState(
      insertSession(randomUUID(), randomUUID(), organizationB, userB, 'WORKER', '8 days', '30 days'),
      '23514',
    );
    const originalAbsoluteExpiry = await client.query<{ absolute_expires_at: Date }>(
      'SELECT absolute_expires_at FROM auth_sessions WHERE id = $1',
      [sessionA],
    );
    await client.query('BEGIN');
    transactionOpen = true;
    await expectSqlState(
      client.query(
        `UPDATE auth_sessions
         SET absolute_expires_at = absolute_expires_at - interval '1 hour'
         WHERE id = $1`,
        [sessionA],
      ),
      '23514',
    );
    await client.query('ROLLBACK');
    transactionOpen = false;
    const unchangedAbsoluteExpiry = await client.query<{ absolute_expires_at: Date }>(
      'SELECT absolute_expires_at FROM auth_sessions WHERE id = $1',
      [sessionA],
    );
    assert.equal(
      unchangedAbsoluteExpiry.rows[0].absolute_expires_at.getTime(),
      originalAbsoluteExpiry.rows[0].absolute_expires_at.getTime(),
    );

    const tokenRecordA = randomUUID();
    const tokenRecordB = randomUUID();
    const tokenHashA = hashOpaqueToken(createOpaqueToken());
    await client.query(
      `INSERT INTO refresh_token_records (
         id, organization_id, user_id, session_id, family_id, token_hash, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, now() + interval '7 days')`,
      [tokenRecordA, organizationA, userA, sessionA, familyA, tokenHashA],
    );
    await expectSqlState(
      runtimeClient.query('DELETE FROM refresh_token_records WHERE id = $1', [tokenRecordA]),
      '23514',
    );
    const currentUser = await client.query<{ rolsuper: boolean }>(
      'SELECT rolsuper FROM pg_roles WHERE rolname = current_user',
    );
    if (currentUser.rows[0]?.rolsuper) {
      await client.query('BEGIN');
      transactionOpen = true;
      await client.query("SET LOCAL session_replication_role = 'replica'");
      await expectSqlState(
        client.query(
          `UPDATE refresh_token_records
           SET token_hash = $1
           WHERE id = $2`,
          [hashOpaqueToken(createOpaqueToken()), tokenRecordA],
        ),
        '23514',
      );
      await client.query('ROLLBACK');
      transactionOpen = false;
    }
    await expectSqlState(
      client.query(
        `INSERT INTO refresh_token_records (
           organization_id, user_id, session_id, family_id, token_hash, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, now() + interval '7 days')`,
        [organizationA, userA, sessionA, familyA, createOpaqueToken()],
      ),
      '23514',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO refresh_token_records (
           organization_id, user_id, session_id, family_id, token_hash, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, now() + interval '7 days')`,
        [organizationA, userA, sessionA, familyA, hashOpaqueToken(createOpaqueToken())],
      ),
      '23505',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO refresh_token_records (
           organization_id, user_id, session_id, family_id, token_hash, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, now() + interval '7 days')`,
        [organizationB, userB, sessionB, familyB, tokenHashA],
      ),
      '23505',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO refresh_token_records (
           organization_id, user_id, session_id, family_id, token_hash, consumed_at, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, now(), now() + interval '7 days')`,
        [organizationB, userB, sessionA, familyA, 'c'.repeat(64)],
      ),
      '23503',
    );

    const tokenHashB = hashOpaqueToken(createOpaqueToken());
    await client.query(
      `INSERT INTO refresh_token_records (
         id, organization_id, user_id, session_id, family_id, token_hash, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, now() + interval '7 days')`,
      [tokenRecordB, organizationB, userB, sessionB, familyB, tokenHashB],
    );
    const nextTokenRecordA = randomUUID();
    await client.query(
      'UPDATE refresh_token_records SET consumed_at = now() WHERE id = $1',
      [tokenRecordA],
    );
    await client.query(
      `INSERT INTO refresh_token_records (
         id, organization_id, user_id, session_id, family_id, token_hash, previous_token_id, expires_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, now() + interval '7 days')`,
      [
        nextTokenRecordA,
        organizationA,
        userA,
        sessionA,
        familyA,
        hashOpaqueToken(createOpaqueToken()),
        tokenRecordA,
      ],
    );
    await expectSqlState(
      client.query(
        'UPDATE refresh_token_records SET token_hash = $1 WHERE id = $2',
        [hashOpaqueToken(createOpaqueToken()), tokenRecordA],
      ),
      '23514',
    );
    await expectSqlState(
      client.query(
        'UPDATE refresh_token_records SET previous_token_id = NULL WHERE id = $1',
        [nextTokenRecordA],
      ),
      '23514',
    );
    await expectSqlState(
      client.query('UPDATE refresh_token_records SET consumed_at = NULL WHERE id = $1', [tokenRecordA]),
      '23514',
    );
    await expectSqlState(
      client.query('DELETE FROM refresh_token_records WHERE id = $1', [tokenRecordA]),
      '23514',
    );
    await expectSqlState(
      client.query('DELETE FROM refresh_token_records WHERE id = $1', [nextTokenRecordA]),
      '23514',
    );
    await client.query('BEGIN');
    transactionOpen = true;
    await expectSqlState(client.query('TRUNCATE refresh_token_records'), '23514');
    await client.query('ROLLBACK');
    transactionOpen = false;
    const retainedTokens = await client.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM refresh_token_records',
    );
    assert.equal(Number(retainedTokens.rows[0].count), 3);

    await client.query(
      'UPDATE refresh_token_records SET revoked_at = now() WHERE id = $1',
      [tokenRecordB],
    );
    await expectSqlState(
      client.query('UPDATE refresh_token_records SET revoked_at = NULL WHERE id = $1', [tokenRecordB]),
      '23514',
    );
    await client.query('BEGIN');
    transactionOpen = true;
    await client.query(
      'UPDATE refresh_token_records SET consumed_at = now() WHERE id = $1',
      [tokenRecordB],
    );
    await expectSqlState(
      client.query('UPDATE refresh_token_records SET revoked_at = NULL WHERE id = $1', [tokenRecordB]),
      '23514',
    );
    await client.query('ROLLBACK');
    transactionOpen = false;
    const rolledBackTokenState = await client.query<{
      consumed_at: Date | null;
      revoked_at: Date | null;
    }>(
      'SELECT consumed_at, revoked_at FROM refresh_token_records WHERE id = $1',
      [tokenRecordB],
    );
    assert.equal(rolledBackTokenState.rows[0].consumed_at, null);
    assert.ok(rolledBackTokenState.rows[0].revoked_at);

    await expectSqlState(
      client.query('DELETE FROM refresh_token_records WHERE id = $1', [tokenRecordA]),
      '23514',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO refresh_token_records (
           organization_id, user_id, session_id, family_id, token_hash, previous_token_id, consumed_at, expires_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, now(), now() + interval '7 days')`,
        [
          organizationA,
          userA,
          sessionA,
          familyA,
          hashOpaqueToken(createOpaqueToken()),
          tokenRecordB,
        ],
      ),
      '23503',
    );

    const expiredSession = randomUUID();
    const expiredFamily = randomUUID();
    const expiredRootToken = randomUUID();
    const expiredLeafToken = randomUUID();
    await client.query(
      `INSERT INTO auth_sessions (
         id, organization_id, user_id, client_type, refresh_family_id,
         created_at, last_activity_at, idle_expires_at, absolute_expires_at
       )
       VALUES (
         $1, $2, $3, 'WORKER', $4,
         now() - interval '28 days',
         now() - interval '2 days',
         now() - interval '1 day',
         now() - interval '1 hour'
       )`,
      [expiredSession, organizationA, userA, expiredFamily],
    );
    await client.query(
      `INSERT INTO refresh_token_records (
         id, organization_id, user_id, session_id, family_id, token_hash,
         created_at, expires_at, consumed_at
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         now() - interval '3 days', now() - interval '2 days', now() - interval '2 days'
       )`,
      [
        expiredRootToken,
        organizationA,
        userA,
        expiredSession,
        expiredFamily,
        hashOpaqueToken(createOpaqueToken()),
      ],
    );
    await client.query(
      `INSERT INTO refresh_token_records (
         id, organization_id, user_id, session_id, family_id, token_hash,
         created_at, expires_at, previous_token_id
       )
       VALUES (
         $1, $2, $3, $4, $5, $6,
         now() - interval '2 days', now() - interval '1 day', $7
       )`,
      [
        expiredLeafToken,
        organizationA,
        userA,
        expiredSession,
        expiredFamily,
        hashOpaqueToken(createOpaqueToken()),
        expiredRootToken,
      ],
    );
    await expectSqlState(
      client.query('DELETE FROM refresh_token_records WHERE id = $1', [expiredRootToken]),
      '23001',
    );
    await client.query('DELETE FROM refresh_token_records WHERE id = $1', [expiredLeafToken]);
    await client.query('DELETE FROM refresh_token_records WHERE id = $1', [expiredRootToken]);

    const resetToken = createOpaqueToken();
    const resetTokenHash = hashOpaqueToken(resetToken);
    await expectSqlState(
      client.query(
        `INSERT INTO password_reset_tokens (
           organization_id, user_id, token_hash, expires_at
         )
         VALUES ($1, $2, $3, now() + interval '30 minutes')`,
        [organizationA, userA, resetToken],
      ),
      '23514',
    );
    await client.query(
      `INSERT INTO password_reset_tokens (
         organization_id, user_id, token_hash, expires_at
       )
       VALUES ($1, $2, $3, now() + interval '30 minutes')`,
      [organizationA, userA, resetTokenHash],
    );
    await expectSqlState(
      client.query(
        `INSERT INTO password_reset_tokens (
           organization_id, user_id, token_hash, expires_at
         )
         VALUES ($1, $2, $3, now() + interval '30 minutes')`,
        [organizationB, userB, resetTokenHash],
      ),
      '23505',
    );
    await client.query('BEGIN');
    transactionOpen = true;
    assert.deepEqual(await claimPasswordResetToken(client, resetTokenHash), {
      organizationId: organizationA,
      userId: userA,
    });
    assert.equal(await claimPasswordResetToken(client, resetTokenHash), null);
    await client.query('COMMIT');
    transactionOpen = false;

    await expectSqlState(
      client.query(
        `INSERT INTO auth_rate_limit_buckets (type, key_digest, window_started_at)
         VALUES ('IDENTIFIER', 'owner@example.com', now())`,
      ),
      '23514',
    );
    await expectSqlState(
      client.query(
        `INSERT INTO auth_rate_limit_buckets (type, key_digest, window_started_at)
         VALUES ('IP', '192.0.2.10', now())`,
      ),
      '23514',
    );
    await client.query(
      `INSERT INTO auth_rate_limit_buckets (type, key_digest, window_started_at)
       VALUES ('IDENTIFIER', $1, now())`,
      [createRateLimitKeyDigest('IDENTIFIER', 'owner@example.com', Buffer.alloc(32, 0x5a))],
    );
  } finally {
    if (schemaCreated) {
      if (transactionOpen) await client.query('ROLLBACK');
      await client.query(`DROP SCHEMA "${schemaName}" CASCADE`);
    }
    if (runtimeConnected) await runtimeClient.end();
    await client.end();
  }
});
