import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import test from 'node:test';
import { ConfigurationError } from '../src/config/env.ts';
import { parseAuthEnvironment } from '../src/modules/auth/auth.config.ts';
import { assertAcceptableNewPassword, hashPassword, verifyPassword } from '../src/modules/auth/auth.password.ts';
import { createPostgresRateLimiter, RateLimitedError } from '../src/modules/auth/auth.rate-limit.ts';
import {
  createCsrfToken,
  isValidCsrfToken,
  signAccessToken,
  verifyAccessToken,
} from '../src/modules/auth/auth.tokens.ts';

const privateKeyValue = () =>
  generateKeyPairSync('ed25519').privateKey.export({ format: 'der', type: 'pkcs8' }).toString('base64');

function environment(overrides: Record<string, string | undefined> = {}) {
  return {
    AUTH_JWT_PRIVATE_KEY: privateKeyValue(),
    AUTH_JWT_ISSUER: 'test-issuer',
    AUTH_JWT_AUDIENCE: 'test-audience',
    AUTH_RATE_LIMIT_KEY: randomBytes(32).toString('base64url'),
    AUTH_CSRF_KEY: randomBytes(32).toString('base64url'),
    AUTH_ALLOWED_ORIGINS: 'http://localhost:3100,http://localhost:5180',
    ...overrides,
  };
}

test('auth configuration applies the approved Argon2id defaults', () => {
  const config = parseAuthEnvironment(environment());
  assert.deepEqual(config.argon2, { memory: 19456, passes: 2, parallelism: 1 });
  assert.equal(config.trustProxy, false);
  assert.deepEqual([...config.allowedOrigins], ['http://localhost:3100', 'http://localhost:5180']);
});

test('auth configuration rejects missing, weak and unsafe values', () => {
  const sharedKey = randomBytes(32).toString('base64url');
  const rsaKey = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey
    .export({ format: 'der', type: 'pkcs8' }).toString('base64');
  const invalid: Record<string, string | undefined>[] = [
    { AUTH_JWT_PRIVATE_KEY: undefined },
    { AUTH_JWT_PRIVATE_KEY: 'not-a-key' },
    { AUTH_JWT_PRIVATE_KEY: rsaKey },
    { AUTH_RATE_LIMIT_KEY: 'short' },
    { AUTH_CSRF_KEY: undefined },
    { AUTH_RATE_LIMIT_KEY: sharedKey, AUTH_CSRF_KEY: sharedKey },
    { AUTH_ALLOWED_ORIGINS: '*' },
    { AUTH_ALLOWED_ORIGINS: 'http://localhost:3100/some/path' },
    { AUTH_ARGON2_MEMORY_KIB: '1024' },
  ];
  for (const overrides of invalid) {
    assert.throws(() => parseAuthEnvironment(environment(overrides)), ConfigurationError, JSON.stringify(Object.keys(overrides)));
  }
});

test('auth configuration errors do not echo secret values', () => {
  assert.throws(
    () => parseAuthEnvironment(environment({ AUTH_JWT_PRIVATE_KEY: 'do-not-echo-this' })),
    (error: unknown) => error instanceof ConfigurationError && !error.message.includes('do-not-echo-this'),
  );
});

test('Argon2id hashes are salted, carry their parameters and verify only the exact password', async () => {
  const params = { memory: 19456, passes: 2, parallelism: 1 };
  const first = await hashPassword('correct horse battery', params);
  const second = await hashPassword('correct horse battery', params);
  assert.match(first, /^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  assert.notEqual(first, second);
  assert.equal(await verifyPassword('correct horse battery', first), true);
  assert.equal(await verifyPassword('correct horse battery ', first), false);
  assert.equal(await verifyPassword('', first), false);
  assert.equal(await verifyPassword('correct horse battery', 'not-a-hash'), false);
});

test('new-password policy rejects short, over-long, common and single-character passwords', () => {
  const rejects = (password: string, code: string) =>
    assert.throws(() => assertAcceptableNewPassword(password), (error: unknown) => (error as { code?: string }).code === code);
  rejects('elevenchars', 'PASSWORD_TOO_SHORT');
  rejects('x'.repeat(1025), 'PASSWORD_TOO_LONG');
  rejects('Password1234', 'PASSWORD_TOO_COMMON');
  rejects('aaaaaaaaaaaa', 'PASSWORD_TOO_COMMON');
  assert.doesNotThrow(() => assertAcceptableNewPassword('tandoor before noon'));
});

test('access tokens round-trip with exactly the approved claims', () => {
  const config = parseAuthEnvironment(environment());
  const identity = { userId: randomUUID(), sessionId: randomUUID() };
  const now = Date.now();
  const claims = verifyAccessToken(config, signAccessToken(config, identity, now), now);
  assert.ok(claims);
  assert.deepEqual(Object.keys(claims).sort(), ['aud', 'exp', 'iat', 'iss', 'jti', 'sid', 'sub']);
  assert.equal(claims.sub, identity.userId);
  assert.equal(claims.sid, identity.sessionId);
  assert.equal(claims.exp - claims.iat, 600);
});

test('access tokens are rejected when expired, tampered, unsigned or issued for something else', () => {
  const values = environment();
  const config = parseAuthEnvironment(values);
  const identity = { userId: randomUUID(), sessionId: randomUUID() };
  const now = Date.now();
  const token = signAccessToken(config, identity, now);
  const [header, payload, signature] = token.split('.');

  assert.equal(verifyAccessToken(config, token, now + 601_000), null, 'expired');
  assert.equal(verifyAccessToken(config, token, now - 120_000), null, 'issued in the future');

  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString());
  const forged = Buffer.from(JSON.stringify({ ...claims, sub: randomUUID() })).toString('base64url');
  assert.equal(verifyAccessToken(config, `${header}.${forged}.${signature}`, now), null, 'tampered payload');

  const none = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  assert.equal(verifyAccessToken(config, `${none}.${payload}.`, now), null, 'alg none');

  const otherKey = parseAuthEnvironment(environment());
  assert.equal(verifyAccessToken(config, signAccessToken(otherKey, identity, now), now), null, 'other key');
  assert.equal(
    verifyAccessToken(config, signAccessToken(parseAuthEnvironment({ ...values, AUTH_JWT_AUDIENCE: 'other' }), identity, now), now),
    null,
    'other audience',
  );
  assert.equal(
    verifyAccessToken(config, signAccessToken(parseAuthEnvironment({ ...values, AUTH_JWT_ISSUER: 'other' }), identity, now), now),
    null,
    'other issuer',
  );

  const longLived = Buffer.from(JSON.stringify({ ...claims, exp: claims.iat + 86_400 })).toString('base64url');
  const resigned = sign(null, Buffer.from(`${header}.${longLived}`), config.jwtPrivateKey).toString('base64url');
  assert.equal(verifyAccessToken(config, `${header}.${longLived}.${resigned}`, now), null, 'lifetime above ten minutes');
  assert.equal(verifyAccessToken(config, 'garbage', now), null);
});

test('CSRF tokens are bound to the refresh token and the client type', () => {
  const config = parseAuthEnvironment(environment());
  const token = createCsrfToken(config, 'WORKER', 'refresh-a');
  assert.equal(isValidCsrfToken(config, 'WORKER', 'refresh-a', token), true);
  assert.equal(isValidCsrfToken(config, 'WORKER', 'refresh-b', token), false);
  assert.equal(isValidCsrfToken(config, 'MANAGEMENT', 'refresh-a', token), false);
  assert.equal(isValidCsrfToken(config, 'WORKER', 'refresh-a', ''), false);
});

test('the rate limiter sends only keyed digests to PostgreSQL and reports the remaining delay', async () => {
  const calls: unknown[][] = [];
  let blocked = false;
  const pool = {
    query: async (text: string, values: unknown[]) => {
      calls.push(values);
      if (text.includes('AS seconds')) return { rows: [{ seconds: 42 }], rowCount: 1 };
      return { rows: [], rowCount: blocked ? 0 : 1 };
    },
  };
  const limiter = createPostgresRateLimiter(pool as never, randomBytes(32));
  const subjects = [
    { type: 'IP' as const, value: '203.0.113.9' },
    { type: 'IDENTIFIER' as const, value: 'owner@example.com' },
  ];

  await limiter.consume(subjects);
  await limiter.forgive(subjects);
  const sent = JSON.stringify(calls);
  assert.equal(sent.includes('203.0.113.9'), false);
  assert.equal(sent.includes('owner@example.com'), false);

  blocked = true;
  await assert.rejects(
    limiter.consume(subjects),
    (error: unknown) => error instanceof RateLimitedError && error.statusCode === 429 && error.retryAfterSeconds === 42,
  );
});
