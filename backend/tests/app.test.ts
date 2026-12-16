import assert from 'node:assert/strict';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { parseEnvironment } from '../src/config/env.ts';
import { AppError } from '../src/shared/errors/app-error.ts';

const config = parseEnvironment({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgresql://localhost/restaurant_sop_test',
  LOG_LEVEL: 'silent',
});

test('health endpoint reports liveness without requiring database credentials or connectivity', async (context) => {
  const app = buildApp({
    config,
    databaseHealthCheck: async () => {
      throw new Error('database must not be checked by the liveness endpoint');
    },
  });
  context.after(() => app.close());

  const response = await app.inject({ method: 'GET', url: '/health' });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ok' });
});

test('readiness endpoint reports ready when the database health check succeeds', async (context) => {
  let checked = false;
  const app = buildApp({
    config,
    databaseHealthCheck: async () => {
      checked = true;
    },
  });
  context.after(() => app.close());

  const response = await app.inject({ method: 'GET', url: '/ready' });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.json(), { status: 'ready' });
  assert.equal(checked, true);
});

test('readiness endpoint checks the database and reports unavailable without leaking errors', async (context) => {
  const app = buildApp({
    config,
    databaseHealthCheck: async () => {
      throw new Error('private database connection detail');
    },
  });
  context.after(() => app.close());

  const response = await app.inject({ method: 'GET', url: '/ready' });

  assert.equal(response.statusCode, 503);
  assert.deepEqual(response.json().error, {
    code: 'DATABASE_UNAVAILABLE',
    message: 'Service is not ready.',
  });
  assert.equal(response.body.includes('private database connection detail'), false);
});

test('central error handler preserves safe application errors and masks unexpected errors', async (context) => {
  const app = buildApp({ config });
  app.get('/test/application-error', async () => {
    throw new AppError(409, 'TEST_CONFLICT', 'The operation conflicts with current state.');
  });
  app.get('/test/unexpected-error', async () => {
    throw new Error('sensitive internal detail');
  });
  context.after(() => app.close());

  const knownError = await app.inject({ method: 'GET', url: '/test/application-error' });
  assert.equal(knownError.statusCode, 409);
  assert.equal(knownError.json().error.code, 'TEST_CONFLICT');

  const unexpectedError = await app.inject({ method: 'GET', url: '/test/unexpected-error' });
  assert.equal(unexpectedError.statusCode, 500);
  assert.equal(unexpectedError.json().error.message, 'An unexpected error occurred.');
  assert.equal(unexpectedError.body.includes('sensitive internal detail'), false);
});
