/**
 * Stage 1 against real PostgreSQL: bootstrap, the PostgreSQL store, locking and the rate limiter.
 *
 * Skipped unless TEST_DATABASE_URL (migrator) and TEST_RUNTIME_DATABASE_URL (runtime) are set. Both
 * must target local `restaurant_sop` on port 5432 or `restaurant_sop_test` on an explicit
 * non-5432 port. Migrations run in a throwaway schema, which is dropped afterwards.
 */
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client, Pool } from 'pg';
import { bootstrapOrganization, BootstrapError } from '../src/modules/auth/auth.bootstrap.ts';
import type { AuthConfig } from '../src/modules/auth/auth.config.ts';
import { createPostgresRateLimiter, RateLimitedError } from '../src/modules/auth/auth.rate-limit.ts';
import { createPostgresAuthStore } from '../src/modules/auth/auth.repository.pg.ts';
import { createAuthService } from '../src/modules/auth/auth.service.ts';

const migratorUrl = process.env.TEST_DATABASE_URL;
const runtimeUrl = process.env.TEST_RUNTIME_DATABASE_URL;

function assertDisposable(name: string, value: string): void {
  const url = new URL(value);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`${name} must point to a local PostgreSQL integration-test target.`);
  }
  const databaseName = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  const port = url.port || '5432';
  const isApprovedTarget = (databaseName === 'restaurant_sop' && port === '5432')
    || (databaseName === 'restaurant_sop_test' && url.port !== '' && port !== '5432');
  if (!isApprovedTarget || url.search || url.hash) {
    throw new Error(`${name} must point to restaurant_sop on port 5432 or restaurant_sop_test on an explicit non-5432 port, without query parameters.`);
  }
}

test('Stage 1 authentication works against PostgreSQL', { skip: !migratorUrl }, async (t) => {
  if (!migratorUrl) return;
  if (!runtimeUrl) throw new Error('TEST_RUNTIME_DATABASE_URL is required.');
  assertDisposable('TEST_DATABASE_URL', migratorUrl);
  assertDisposable('TEST_RUNTIME_DATABASE_URL', runtimeUrl);

  const schemaName = `auth_flow_${randomUUID().replace(/-/g, '')}`;
  const migrator = new Client({ connectionString: migratorUrl });
  await migrator.connect();
  await migrator.query(`CREATE SCHEMA "${schemaName}"`);
  const pool = new Pool({ connectionString: runtimeUrl, max: 6, options: `-c search_path=${schemaName}` });

  try {
    await migrator.query(`GRANT USAGE ON SCHEMA "${schemaName}" TO restaurant_sop_app`);
    await migrator.query(`SET search_path TO "${schemaName}"`);
    const directory = fileURLToPath(new URL('../drizzle/', import.meta.url));
    for (const file of (await readdir(directory)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort()) {
      const sql = await readFile(join(directory, file), 'utf8');
      await migrator.query(sql.replaceAll('"public".', `"${schemaName}".`));
    }

    const keys = generateKeyPairSync('ed25519');
    const config: AuthConfig = {
      jwtPrivateKey: keys.privateKey,
      jwtPublicKey: keys.publicKey,
      issuer: 'integration',
      audience: 'integration',
      rateLimitKey: randomBytes(32),
      csrfKey: randomBytes(32),
      allowedOrigins: new Set(['http://localhost:3100']),
      argon2: { memory: 1024, passes: 1, parallelism: 1 },
      trustProxy: false,
    };
    const store = createPostgresAuthStore(pool);
    const mail: string[] = [];
    const service = createAuthService({
      config,
      store,
      rateLimiter: { consume: async () => {}, forgive: async () => {} },
      mailer: { sendPasswordReset: async (_email, token) => void mail.push(token) },
    });
    const ip = '127.0.0.1';
    const email = 'owner@example.com';
    let password = 'tandoor before noon';
    const login = () => service.login('MANAGEMENT', email, password, ip);

    await t.test('bootstrap is atomic and refuses a taken email', async () => {
      const created = await bootstrapOrganization(pool, { organizationName: 'Test Kitchen', ownerName: 'Test Owner', ownerEmail: email });
      await service.completeAccountSetup(created.setupToken, password, ip);
      await assert.rejects(
        bootstrapOrganization(pool, { organizationName: 'Second', ownerName: 'Other', ownerEmail: email }),
        BootstrapError,
      );
      const organizations = await pool.query('SELECT count(*)::int AS count FROM organizations');
      assert.equal(organizations.rows[0].count, 1);
    });

    await t.test('the application role cannot delete setup-token history', async () => {
      await assert.rejects(pool.query('DELETE FROM account_setup_tokens'), { code: '42501' });
    });

    await t.test('login, authenticate, rotate, then detect reuse', async () => {
      const first = await login();
      assert.equal((await service.authenticate(first.body.accessToken)).role, 'OWNER');
      const second = await service.refresh('MANAGEMENT', first.refreshToken);
      assert.notEqual(second.refreshToken, first.refreshToken);
      await assert.rejects(service.refresh('MANAGEMENT', first.refreshToken), { code: 'UNAUTHENTICATED' });
      await assert.rejects(service.refresh('MANAGEMENT', second.refreshToken), { code: 'UNAUTHENTICATED' });
      await assert.rejects(service.authenticate(second.body.accessToken), { code: 'UNAUTHENTICATED' });
      const session = await pool.query('SELECT revocation_reason FROM auth_sessions WHERE id = $1', [first.body.session.id]);
      assert.equal(session.rows[0].revocation_reason, 'REFRESH_REUSE');
    });

    await t.test('two simultaneous refreshes with one token produce at most one successor', async () => {
      const issued = await login();
      const results = await Promise.allSettled([
        service.refresh('MANAGEMENT', issued.refreshToken),
        service.refresh('MANAGEMENT', issued.refreshToken),
      ]);
      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
      const state = await pool.query(
        `SELECT revocation_reason,
                (SELECT count(*)::int FROM refresh_token_records
                  WHERE session_id = $1 AND consumed_at IS NULL AND revoked_at IS NULL) AS active
         FROM auth_sessions WHERE id = $1`,
        [issued.body.session.id],
      );
      assert.deepEqual(state.rows[0], { revocation_reason: 'REFRESH_REUSE', active: 0 });
    });

    await t.test('logout revokes only its own session', async () => {
      const one = await login();
      const two = await login();
      await service.logout('MANAGEMENT', one.refreshToken);
      await assert.rejects(service.authenticate(one.body.accessToken), { code: 'UNAUTHENTICATED' });
      await service.authenticate(two.body.accessToken);
    });

    await t.test('password change keeps the current session and revokes the others', async () => {
      const here = await login();
      const elsewhere = await login();
      const context = await service.authenticate(here.body.accessToken);
      await service.changePassword(context, password, 'biryani after dark', ip);
      password = 'biryani after dark';
      await service.authenticate(here.body.accessToken);
      await assert.rejects(service.authenticate(elsewhere.body.accessToken), { code: 'UNAUTHENTICATED' });
      await service.refresh('MANAGEMENT', here.refreshToken);
    });

    await t.test('a reset token can be claimed once, even concurrently, and revokes sessions', async () => {
      const before = await login();
      await service.requestPasswordReset(email, ip);
      assert.equal(mail.length, 1);
      const results = await Promise.allSettled([
        service.completePasswordReset(mail[0], 'chutney at midnight', ip),
        service.completePasswordReset(mail[0], 'chutney at midnight', ip),
      ]);
      assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
      password = 'chutney at midnight';
      await assert.rejects(service.authenticate(before.body.accessToken), { code: 'UNAUTHENTICATED' });
      await login();
    });

    await t.test('only one setup link per user is open at a time', async () => {
      const owner = await store.findLogin(email);
      assert.ok(owner);
      const older = await service.issueAccountSetupToken(owner.userId, owner.userId);
      await service.issueAccountSetupToken(owner.userId, owner.userId);
      await assert.rejects(service.completeAccountSetup(older.token, 'a different phrase', ip), { code: 'INVALID_OR_EXPIRED_TOKEN' });
      const open = await pool.query('SELECT count(*)::int AS count FROM account_setup_tokens WHERE consumed_at IS NULL AND revoked_at IS NULL');
      assert.equal(open.rows[0].count, 1);
    });

    await t.test('an inactive user cannot sign in or keep using a session', async () => {
      const issued = await login();
      await pool.query(`UPDATE users SET status = 'INACTIVE', deactivated_at = now()`);
      await assert.rejects(service.authenticate(issued.body.accessToken), { code: 'UNAUTHENTICATED' });
      await assert.rejects(service.refresh('MANAGEMENT', issued.refreshToken), { code: 'UNAUTHENTICATED' });
      await assert.rejects(login(), { code: 'INVALID_CREDENTIALS' });
    });

    await t.test('the rate limiter delays after the free attempts and forgives on success', async () => {
      const limiter = createPostgresRateLimiter(pool, config.rateLimitKey);
      const subjects = [{ type: 'IDENTIFIER' as const, value: 'limited@example.com' }];
      for (let attempt = 0; attempt < 6; attempt += 1) await limiter.consume(subjects);
      await assert.rejects(limiter.consume(subjects), RateLimitedError);
      await limiter.forgive(subjects);
      await limiter.consume(subjects);
    });
  } finally {
    await pool.end();
    await migrator.query(`DROP SCHEMA "${schemaName}" CASCADE`);
    await migrator.end();
  }
});
