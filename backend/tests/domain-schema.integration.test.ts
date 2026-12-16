import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client, Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { buildApp } from '../src/app.ts';
import { parseEnvironment } from '../src/config/env.ts';
import { schema } from '../src/database/schema.ts';
import type { AuthConfig } from '../src/modules/auth/auth.config.ts';
import { createPostgresRateLimiter } from '../src/modules/auth/auth.rate-limit.ts';
import { createPostgresAuthStore } from '../src/modules/auth/auth.repository.pg.ts';
import { createAuthService } from '../src/modules/auth/auth.service.ts';
import { hashPassword } from '../src/modules/auth/auth.password.ts';
import {
  ManagementLoginResponseSchema,
  WorkerLoginResponseSchema,
} from '../src/modules/auth/auth.schemas.ts';
import { OutletResponseSchema } from '../src/modules/organization/organization.schemas.ts';

const migratorUrl = process.env.TEST_DATABASE_URL;
const runtimeUrl = process.env.TEST_RUNTIME_DATABASE_URL;

function assertLocalTarget(name: string, value: string): void {
  const url = new URL(value);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${name} must point to a local PostgreSQL integration-test target.`);
  }
  const database = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  const port = url.port || '5432';
  const approved = (database === 'restaurant_sop' && port === '5432')
    || (database === 'restaurant_sop_test' && url.port !== '' && port !== '5432');
  if (!approved || url.search || url.hash) {
    throw new Error(`${name} must point to restaurant_sop on port 5432 or restaurant_sop_test on an explicit non-5432 port.`);
  }
}

function hasSqlState(error: unknown, state: string): boolean {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === state;
}

test('operational domain schema enforces tenant, role and assignment-history integrity in PostgreSQL', {
  skip: !migratorUrl,
}, async () => {
  if (!migratorUrl) return;
  if (!runtimeUrl) throw new Error('TEST_RUNTIME_DATABASE_URL is required for PostgreSQL integration tests.');
  assertLocalTarget('TEST_DATABASE_URL', migratorUrl);
  assertLocalTarget('TEST_RUNTIME_DATABASE_URL', runtimeUrl);

  const migrator = new Client({ connectionString: migratorUrl });
  const schemaName = `domain_test_${randomUUID().replace(/-/g, '')}`;
  let runtime: Client | undefined;
  let created = false;

  try {
    await migrator.connect();
    const identity = await migrator.query<{ current_user: string; session_user: string }>(
      'SELECT current_user, session_user',
    );
    assert.deepEqual(identity.rows[0], {
      current_user: 'restaurant_sop_migrator',
      session_user: 'restaurant_sop_migrator',
    });

    await migrator.query(`CREATE SCHEMA "${schemaName}"`);
    created = true;
    await migrator.query(`GRANT USAGE ON SCHEMA "${schemaName}" TO restaurant_sop_app`);
    await migrator.query(
      `ALTER DEFAULT PRIVILEGES FOR ROLE restaurant_sop_migrator IN SCHEMA "${schemaName}"
       GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO restaurant_sop_app`,
    );
    await migrator.query(`SET search_path TO "${schemaName}"`);

    const migrationsDirectory = fileURLToPath(new URL('../drizzle/', import.meta.url));
    const migrations = (await readdir(migrationsDirectory))
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .sort();
    assert.ok(migrations.length >= 3, 'Generate the operational domain migration before running this test.');
    for (const migration of migrations) {
      const contents = await readFile(join(migrationsDirectory, migration), 'utf8');
      await migrator.query(contents.replaceAll('"public".', `"${schemaName}".`));
    }

    runtime = new Client({
      connectionString: runtimeUrl,
      options: `-c search_path=${schemaName}`,
    });
    await runtime.connect();
    const runtimeIdentity = await runtime.query<{ current_user: string; session_user: string }>(
      'SELECT current_user, session_user',
    );
    assert.deepEqual(runtimeIdentity.rows[0], {
      current_user: 'restaurant_sop_runtime',
      session_user: 'restaurant_sop_runtime',
    });

    const orgOne = randomUUID();
    const orgTwo = randomUUID();
    const ownerId = randomUUID();
    const adminOne = randomUUID();
    const adminTwo = randomUUID();
    const supervisorId = randomUUID();
    const workerId = randomUUID();
    const outletOne = randomUUID();
    const outletTwo = randomUUID();
    const outletThree = randomUUID();

    await runtime.query('INSERT INTO organizations (id, name) VALUES ($1, $2), ($3, $4)', [
      orgOne, 'First Tenant', orgTwo, 'Second Tenant',
    ]);
    await runtime.query(
      `INSERT INTO users (id, organization_id, display_name, role)
       VALUES ($1, $2, 'Owner', 'OWNER'), ($3, $2, 'Admin One', 'ADMIN'),
              ($4, $2, 'Admin Two', 'ADMIN'), ($5, $2, 'Supervisor', 'SUPERVISOR'),
              ($6, $2, 'Worker', 'WORKER')`,
      [ownerId, orgOne, adminOne, adminTwo, supervisorId, workerId],
    );
    await runtime.query(
      `INSERT INTO admin_profiles (organization_id, user_id)
       VALUES ($1, $2), ($1, $3)`,
      [orgOne, adminOne, adminTwo],
    );
    await runtime.query('INSERT INTO supervisor_profiles (organization_id, user_id) VALUES ($1, $2)', [
      orgOne, supervisorId,
    ]);
    await runtime.query(
      `INSERT INTO worker_profiles (organization_id, user_id, job_title)
       VALUES ($1, $2, 'Kitchen Staff')`,
      [orgOne, workerId],
    );

    await assert.rejects(
      runtime.query('INSERT INTO supervisor_profiles (organization_id, user_id) VALUES ($1, $2)', [
        orgOne, adminOne,
      ]),
      (error: unknown) => hasSqlState(error, '23503'),
    );

    await runtime.query(
      `INSERT INTO outlets (id, organization_id, name, area, city, address, latitude, longitude, timezone)
       VALUES
         ($1, $2, 'First Outlet', 'Area One', 'Mumbai', 'Address One', 19.05, 72.84, 'Asia/Kolkata'),
         ($3, $2, 'Second Outlet', 'Area Two', 'Mumbai', 'Address Two', 19.06, 72.85, 'Asia/Kolkata'),
         ($4, $5, 'Foreign Outlet', 'Area Three', 'Pune', 'Address Three', 18.53, 73.89, 'Asia/Kolkata')`,
      [outletOne, orgOne, outletThree, outletTwo, orgTwo],
    );

    const firstAssignment = await runtime.query<{ id: string }>(
      `INSERT INTO outlet_admin_assignments (organization_id, outlet_id, admin_user_id, assigned_by_user_id)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [orgOne, outletOne, adminOne, ownerId],
    );
    await assert.rejects(
      runtime.query(
        `INSERT INTO outlet_admin_assignments (organization_id, outlet_id, admin_user_id, assigned_by_user_id)
         VALUES ($1, $2, $3, $4)`,
        [orgOne, outletOne, adminTwo, ownerId],
      ),
      (error: unknown) => hasSqlState(error, '23505'),
    );
    await assert.rejects(
      runtime.query(
        `INSERT INTO outlet_admin_assignments (organization_id, outlet_id, admin_user_id, assigned_by_user_id)
         VALUES ($1, $2, $3, $4)`,
        [orgOne, outletTwo, adminOne, ownerId],
      ),
      (error: unknown) => hasSqlState(error, '23503'),
    );
    await runtime.query(
      `UPDATE outlet_admin_assignments
       SET ended_at = started_at + interval '1 second', end_reason = 'REASSIGNED'
       WHERE id = $1`,
      [firstAssignment.rows[0].id],
    );
    await runtime.query(
      `INSERT INTO outlet_admin_assignments (organization_id, outlet_id, admin_user_id, assigned_by_user_id)
       VALUES ($1, $2, $3, $4)`,
      [orgOne, outletOne, adminTwo, ownerId],
    );

    await runtime.query(
      `INSERT INTO supervisor_outlet_assignments
         (organization_id, outlet_id, supervisor_user_id, assigned_by_user_id)
       VALUES ($1, $2, $3, $4), ($1, $5, $3, $4)`,
      [orgOne, outletOne, supervisorId, ownerId, outletThree],
    );
    await assert.rejects(
      runtime.query(
        `INSERT INTO supervisor_outlet_assignments
           (organization_id, outlet_id, supervisor_user_id, assigned_by_user_id)
         VALUES ($1, $2, $3, $4)`,
        [orgOne, outletOne, supervisorId, ownerId],
      ),
      (error: unknown) => hasSqlState(error, '23505'),
    );

    const workerAssignment = await runtime.query<{ id: string }>(
      `INSERT INTO worker_outlet_assignments
         (organization_id, outlet_id, worker_user_id, assigned_by_user_id, shift)
       VALUES ($1, $2, $3, $4, 'MORNING') RETURNING id`,
      [orgOne, outletOne, workerId, ownerId],
    );
    await assert.rejects(
      runtime.query(
        `INSERT INTO worker_outlet_assignments
           (organization_id, outlet_id, worker_user_id, assigned_by_user_id, shift)
         VALUES ($1, $2, $3, $4, 'EVENING')`,
        [orgOne, outletThree, workerId, ownerId],
      ),
      (error: unknown) => hasSqlState(error, '23505'),
    );
    await assert.rejects(
      runtime.query(
        `INSERT INTO worker_outlet_assignments
           (organization_id, outlet_id, worker_user_id, assigned_by_user_id, shift)
         VALUES ($1, $2, $3, $4, 'EVENING')`,
        [orgTwo, outletTwo, workerId, ownerId],
      ),
      (error: unknown) => hasSqlState(error, '23503'),
    );
    await runtime.query(
      `UPDATE worker_outlet_assignments
       SET ended_at = started_at + interval '1 second', end_reason = 'TRANSFERRED'
       WHERE id = $1`,
      [workerAssignment.rows[0].id],
    );
    await runtime.query(
      `INSERT INTO worker_outlet_assignments
         (organization_id, outlet_id, worker_user_id, assigned_by_user_id, shift)
       VALUES ($1, $2, $3, $4, 'EVENING')`,
      [orgOne, outletThree, workerId, ownerId],
    );
    const history = await runtime.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM worker_outlet_assignments WHERE organization_id = $1 AND worker_user_id = $2`,
      [orgOne, workerId],
    );
    assert.equal(history.rows[0].count, 2);

    const apiPool = new Pool({
      connectionString: runtimeUrl,
      options: `-c search_path=${schemaName}`,
      max: 4,
    });
    const keyPair = generateKeyPairSync('ed25519');
    const authConfig: AuthConfig = {
      jwtPrivateKey: keyPair.privateKey,
      jwtPublicKey: keyPair.publicKey,
      issuer: 'integration',
      audience: 'integration',
      rateLimitKey: randomBytes(32),
      csrfKey: randomBytes(32),
      allowedOrigins: new Set(['http://localhost:3100', 'http://localhost:5180']),
      argon2: { memory: 1024, passes: 1, parallelism: 1 },
      trustProxy: false,
    };
    const ownerEmail = 'domain-owner@example.test';
    const adminEmail = 'domain-admin@example.test';
    const supervisorEmail = 'domain-supervisor@example.test';
    const workerEmployeeId = 'EMP-TEST-1001';
    const ownerPassword = 'integration owner passphrase';
    const adminPassword = 'integration admin passphrase';
    const supervisorPassword = 'integration supervisor passphrase';
    const workerPassword = 'integration worker passphrase';
    await runtime.query(
      `INSERT INTO user_login_identifiers
         (organization_id, user_id, type, normalized_identifier, verified_at)
       VALUES ($1, $2, 'EMAIL', $3, now()), ($1, $4, 'EMAIL', $5, now()),
              ($1, $6, 'EMAIL', $7, now()), ($1, $8, 'EMPLOYEE_ID', $9, null)`,
      [
        orgOne,
        ownerId,
        ownerEmail,
        adminOne,
        adminEmail,
        supervisorId,
        supervisorEmail,
        workerId,
        workerEmployeeId.toLowerCase(),
      ],
    );
    await runtime.query(
      `INSERT INTO password_credentials (organization_id, user_id, password_hash)
       VALUES ($1, $2, $3), ($1, $4, $5), ($1, $6, $7), ($1, $8, $9)`,
      [
        orgOne,
        ownerId,
        await hashPassword(ownerPassword, authConfig.argon2),
        adminOne,
        await hashPassword(adminPassword, authConfig.argon2),
        supervisorId,
        await hashPassword(supervisorPassword, authConfig.argon2),
        workerId,
        await hashPassword(workerPassword, authConfig.argon2),
      ],
    );
    const authService = createAuthService({
      config: authConfig,
      store: createPostgresAuthStore(apiPool),
      rateLimiter: createPostgresRateLimiter(apiPool, authConfig.rateLimitKey),
    });
    const app = buildApp({
      config: parseEnvironment({
        NODE_ENV: 'test',
        DATABASE_URL: runtimeUrl,
        LOG_LEVEL: 'silent',
      }),
      database: { db: drizzle(apiPool, { schema }), pool: apiPool },
      auth: { config: authConfig, service: authService },
    });
    try {
      const ownerLoginResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/management/login',
        headers: { origin: 'http://localhost:3100' },
        payload: { email: ownerEmail, password: ownerPassword },
      });
      assert.equal(ownerLoginResponse.statusCode, 200);
      const ownerLogin = ManagementLoginResponseSchema.parse(ownerLoginResponse.json());
      const ownerHeaders = { authorization: `Bearer ${ownerLogin.accessToken}` };

      const createResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/outlets',
        headers: ownerHeaders,
        payload: {
          name: 'API Outlet',
          area: 'Test Area',
          city: 'Mumbai',
          address: 'API test address',
          latitude: 19.07,
          longitude: 72.86,
          timezone: 'Asia/Kolkata',
          geofenceRadiusM: 100,
        },
      });
      assert.equal(createResponse.statusCode, 201);
      const createdOutlet = OutletResponseSchema.parse(createResponse.json());
      assert.equal(createdOutlet.admin, null);

      const assignmentResponse = await app.inject({
        method: 'PUT',
        url: `/api/v1/outlets/${createdOutlet.id}/admin`,
        headers: ownerHeaders,
        payload: { adminUserId: adminOne, expectedAdminUserId: null },
      });
      assert.equal(assignmentResponse.statusCode, 200);
      assert.equal(assignmentResponse.json().adminUserId, adminOne);

      const staleAssignmentResponse = await app.inject({
        method: 'PUT',
        url: `/api/v1/outlets/${createdOutlet.id}/admin`,
        headers: ownerHeaders,
        payload: { adminUserId: adminTwo, expectedAdminUserId: null },
      });
      assert.equal(staleAssignmentResponse.statusCode, 409);

      const ownerListResponse = await app.inject({
        method: 'GET',
        url: '/api/v1/outlets',
        headers: ownerHeaders,
      });
      assert.equal(ownerListResponse.statusCode, 200);
      assert.equal(
        ownerListResponse.json().outlets.find((outlet: { id: string }) => outlet.id === createdOutlet.id).admin.id,
        adminOne,
      );

      const adminLoginResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/management/login',
        headers: { origin: 'http://localhost:3100' },
        payload: { email: adminEmail, password: adminPassword },
      });
      assert.equal(adminLoginResponse.statusCode, 200);
      const adminLogin = ManagementLoginResponseSchema.parse(adminLoginResponse.json());
      const adminHeaders = { authorization: `Bearer ${adminLogin.accessToken}` };

      const adminOutlets = await app.inject({
        method: 'GET',
        url: '/api/v1/outlets',
        headers: adminHeaders,
      });
      assert.equal(adminOutlets.statusCode, 200);
      assert.deepEqual(adminOutlets.json().outlets.map((outlet: { id: string }) => outlet.id), [createdOutlet.id]);

      const updateResponse = await app.inject({
        method: 'PATCH',
        url: `/api/v1/outlets/${createdOutlet.id}`,
        headers: adminHeaders,
        payload: { name: 'Updated API Outlet' },
      });
      assert.equal(updateResponse.statusCode, 200);
      assert.equal(updateResponse.json().name, 'Updated API Outlet');

      const forbiddenCreate = await app.inject({
        method: 'POST',
        url: '/api/v1/outlets',
        headers: adminHeaders,
        payload: {
          name: 'Unauthorized Outlet',
          area: 'Area',
          city: 'Mumbai',
          address: 'Address',
          latitude: 19,
          longitude: 72,
          timezone: 'Asia/Kolkata',
          geofenceRadiusM: 100,
        },
      });
      assert.equal(forbiddenCreate.statusCode, 403);

      const supervisorLoginResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/management/login',
        headers: { origin: 'http://localhost:3100' },
        payload: { email: supervisorEmail, password: supervisorPassword },
      });
      assert.equal(supervisorLoginResponse.statusCode, 200);
      const supervisorLogin = ManagementLoginResponseSchema.parse(supervisorLoginResponse.json());
      const supervisorOutlets = await app.inject({
        method: 'GET',
        url: '/api/v1/outlets',
        headers: { authorization: `Bearer ${supervisorLogin.accessToken}` },
      });
      assert.equal(supervisorOutlets.statusCode, 200);
      assert.deepEqual(
        supervisorOutlets.json().outlets.map((outlet: { id: string }) => outlet.id).sort(),
        [outletOne, outletThree].sort(),
      );

      const workerLoginResponse = await app.inject({
        method: 'POST',
        url: '/api/v1/auth/worker/login',
        headers: { origin: 'http://localhost:5180' },
        payload: { identifier: workerEmployeeId, password: workerPassword },
      });
      assert.equal(workerLoginResponse.statusCode, 200);
      const workerLogin = WorkerLoginResponseSchema.parse(workerLoginResponse.json());
      const workerOutlets = await app.inject({
        method: 'GET',
        url: '/api/v1/outlets',
        headers: { authorization: `Bearer ${workerLogin.accessToken}` },
      });
      assert.equal(workerOutlets.statusCode, 200);
      assert.deepEqual(workerOutlets.json().outlets.map((outlet: { id: string }) => outlet.id), [outletThree]);

      const invalidTimezone = await app.inject({
        method: 'POST',
        url: '/api/v1/outlets',
        headers: ownerHeaders,
        payload: {
          name: 'Invalid Outlet',
          area: 'Area',
          city: 'Mumbai',
          address: 'Address',
          latitude: 19,
          longitude: 72,
          timezone: 'Not/A_Timezone',
          geofenceRadiusM: 100,
        },
      });
      assert.equal(invalidTimezone.statusCode, 400);

      const foreignOutlet = await app.inject({
        method: 'GET',
        url: `/api/v1/outlets/${outletTwo}`,
        headers: ownerHeaders,
      });
      assert.equal(foreignOutlet.statusCode, 404);
    } finally {
      await app.close();
    }

    await assert.rejects(
      runtime.query('DELETE FROM worker_outlet_assignments WHERE id = $1', [workerAssignment.rows[0].id]),
      (error: unknown) => hasSqlState(error, '42501'),
    );
    await assert.rejects(
      runtime.query(`INSERT INTO users (organization_id, display_name, role, status) VALUES ($1, 'Invalid', 'WORKER', 'INACTIVE')`, [
        orgOne,
      ]),
      (error: unknown) => hasSqlState(error, '23514'),
    );
  } finally {
    await runtime?.end();
    if (created) await migrator.query(`DROP SCHEMA "${schemaName}" CASCADE`);
    await migrator.end();
  }
});
