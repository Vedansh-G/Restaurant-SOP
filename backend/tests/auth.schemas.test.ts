import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AuthTokensResponseSchema,
  CookieAuthHeadersSchema,
  CurrentUserRequestHeadersSchema,
  ManagementLoginRequestSchema,
  ManagementLoginResponseSchema,
  NoBodyRequestSchema,
  PasswordChangeRequestSchema,
  PasswordResetCompletionRequestSchema,
  PasswordResetRequestSchema,
  WorkerLoginRequestSchema,
  WorkerLoginResponseSchema,
} from '../src/modules/auth/auth.schemas.ts';

test('Worker login trims and lowercases identifiers without changing passwords', () => {
  assert.deepEqual(WorkerLoginRequestSchema.parse({
    identifier: '  EMP-1001 ',
    password: ' pass phrase ',
  }), {
    identifier: 'emp-1001',
    password: ' pass phrase ',
  });

  assert.deepEqual(WorkerLoginRequestSchema.parse({
    identifier: '  WORKER@EXAMPLE.COM ',
    password: 'password',
  }).identifier, 'worker@example.com');

  assert.equal(
    WorkerLoginRequestSchema.parse({ identifier: '\t\u00a0EMP-1001\u00a0\r\n', password: 'password' }).identifier,
    'emp-1001',
  );
});

test('management login validates and normalizes email', () => {
  assert.deepEqual(ManagementLoginRequestSchema.parse({
    email: '  OWNER@EXAMPLE.COM ',
    password: 'password',
  }), {
    email: 'owner@example.com',
    password: 'password',
  });

  assert.throws(() => ManagementLoginRequestSchema.parse({
    email: 'not-an-email',
    password: 'password',
  }));
});

test('login bodies reject missing values, blank identifiers and client-supplied authority', () => {
  assert.throws(() => WorkerLoginRequestSchema.parse({ identifier: '  ', password: 'password' }));
  assert.throws(() => WorkerLoginRequestSchema.parse({
    identifier: 'emp-1001',
    password: 'password',
    role: 'OWNER',
  }));
  assert.throws(() => ManagementLoginRequestSchema.parse({ email: 'owner@example.com' }));
});

test('new passwords enforce the minimum without trimming passphrases', () => {
  const parsed = PasswordChangeRequestSchema.parse({
    currentPassword: 'current',
    newPassword: '  long passphrase  ',
  });
  assert.equal(parsed.newPassword, '  long passphrase  ');

  assert.throws(() => PasswordChangeRequestSchema.parse({
    currentPassword: 'current',
    newPassword: 'short',
  }));
  assert.throws(() => PasswordResetCompletionRequestSchema.parse({
    token: 'reset-token',
    newPassword: 'short',
  }));
});

test('password reset validates and normalizes the email address', () => {
  assert.deepEqual(PasswordResetRequestSchema.parse({ email: ' OWNER@EXAMPLE.COM ' }), {
    email: 'owner@example.com',
  });
  assert.throws(() => PasswordResetRequestSchema.parse({ email: 'not-an-email' }));
});

test('cookie-authenticated request contracts require a CSRF header', () => {
  assert.equal(CookieAuthHeadersSchema.parse({ 'x-csrf-token': 'csrf-value' })['x-csrf-token'], 'csrf-value');
  assert.throws(() => CookieAuthHeadersSchema.parse({}));
});

test('authenticated read contracts require a bearer token and no request body', () => {
  assert.equal(
    CurrentUserRequestHeadersSchema.parse({ authorization: 'Bearer access-token' }).authorization,
    'Bearer access-token',
  );
  assert.throws(() => CurrentUserRequestHeadersSchema.parse({ authorization: 'access-token' }));
  assert.equal(NoBodyRequestSchema.parse(undefined), undefined);
  assert.throws(() => NoBodyRequestSchema.parse({}));
});

test('authentication response contract requires a ten-minute bearer token and session expiry data', () => {
  const now = new Date();
  const response = {
    accessToken: 'signed-jwt',
    tokenType: 'Bearer',
    expiresIn: 600,
    user: {
      id: '00000000-0000-4000-8000-000000000001',
      displayName: 'Example User',
      role: 'WORKER',
    },
    session: {
      id: '00000000-0000-4000-8000-000000000002',
      clientType: 'WORKER',
      idleExpiresAt: new Date(now.getTime() + 60_000).toISOString(),
      absoluteExpiresAt: new Date(now.getTime() + 120_000).toISOString(),
    },
  };
  assert.deepEqual(AuthTokensResponseSchema.parse(response), response);
  assert.deepEqual(WorkerLoginResponseSchema.parse(response), response);
  assert.throws(() => ManagementLoginResponseSchema.parse(response));
  assert.throws(() => AuthTokensResponseSchema.parse({ ...response, expiresIn: 900 }));
  assert.throws(() => AuthTokensResponseSchema.parse({
    ...response,
    user: { ...response.user, passwordHash: 'secret-hash' },
  }));
  assert.throws(() => AuthTokensResponseSchema.parse({
    ...response,
    refreshToken: 'opaque-secret',
  }));
  assert.throws(() => AuthTokensResponseSchema.parse({
    ...response,
    session: {
      ...response.session,
      idleExpiresAt: new Date(now.getTime() + 180_000).toISOString(),
    },
  }));
});
