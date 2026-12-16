import assert from 'node:assert/strict';
import test from 'node:test';
import { ConfigurationError, parseEnvironment } from '../src/config/env.ts';

test('environment parsing applies safe defaults and accepts a PostgreSQL URL', () => {
  const config = parseEnvironment({ DATABASE_URL: 'postgresql://localhost/restaurant_sop_test' });

  assert.equal(config.HOST, '127.0.0.1');
  assert.equal(config.PORT, 3001);
  assert.equal(config.DATABASE_POOL_MAX, 10);
  assert.equal(config.LOG_LEVEL, 'info');
  assert.equal(config.NODE_ENV, 'development');
});

test('environment parsing rejects missing and non-PostgreSQL database URLs without echoing values', () => {
  assert.throws(
    () => parseEnvironment({}),
    (error: unknown) => error instanceof ConfigurationError && error.message.includes('DATABASE_URL'),
  );

  const secret = 'do-not-echo-this-value';
  assert.throws(
    () => parseEnvironment({ DATABASE_URL: `https://${secret}` }),
    (error: unknown) => error instanceof ConfigurationError && !error.message.includes(secret),
  );
});

test('environment parsing rejects invalid ports and pool sizes', () => {
  assert.throws(() => parseEnvironment({
    DATABASE_URL: 'postgresql://localhost/restaurant_sop_test',
    PORT: '70000',
  }), ConfigurationError);

  assert.throws(() => parseEnvironment({
    DATABASE_URL: 'postgresql://localhost/restaurant_sop_test',
    DATABASE_POOL_MAX: '0',
  }), ConfigurationError);
});
