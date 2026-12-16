import assert from 'node:assert/strict';
import test from 'node:test';
import type { DestinationStream } from 'pino';
import { createLogger } from '../src/config/logger.ts';
import { parseEnvironment } from '../src/config/env.ts';

test('structured logger redacts password, token, cookie, secret and database URL fields', () => {
  let output = '';
  const destination: DestinationStream = {
    write(chunk) {
      output += chunk;
    },
  };
  const config = parseEnvironment({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgresql://localhost/restaurant_sop_test',
  });
  const logger = createLogger(config, destination);

  logger.info({
    password: 'password-secret',
    token: 'access-token-secret',
    refreshToken: 'refresh-token-secret',
    secret: 'application-secret',
    DATABASE_URL: 'database-url-secret',
    req: {
      headers: {
        authorization: 'authorization-secret',
        cookie: 'cookie-secret',
      },
      body: { password: 'nested-password-secret' },
    },
  }, 'redaction test');
  logger.flush();

  for (const secret of [
    'password-secret',
    'access-token-secret',
    'refresh-token-secret',
    'application-secret',
    'database-url-secret',
    'authorization-secret',
    'cookie-secret',
    'nested-password-secret',
  ]) {
    assert.equal(output.includes(secret), false, `${secret} must not appear in logs`);
  }
  assert.match(output, /\[REDACTED\]/);
});
