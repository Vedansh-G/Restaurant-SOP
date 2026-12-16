import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createOpaqueToken,
  createRateLimitKeyDigest,
  hashOpaqueToken,
} from '../src/modules/auth/auth.crypto.ts';

test('opaque tokens use 32 random bytes and only their SHA-256 hashes are persistence-shaped', () => {
  const token = createOpaqueToken();
  const tokenHash = hashOpaqueToken(token);

  assert.match(token, /^[A-Za-z0-9_-]{43}$/);
  assert.match(tokenHash, /^[0-9a-f]{64}$/);
  assert.notEqual(tokenHash, token);
  assert.throws(() => hashOpaqueToken(tokenHash));
});

test('rate-limit identifiers and IPs are stored as keyed digests, not raw subjects', () => {
  const key = Buffer.alloc(32, 0x5a);
  const identifierDigest = createRateLimitKeyDigest('IDENTIFIER', ' OWNER@EXAMPLE.COM ', key);
  const ipDigest = createRateLimitKeyDigest('IP', '192.0.2.10', key);

  assert.match(identifierDigest, /^[0-9a-f]{64}$/);
  assert.match(ipDigest, /^[0-9a-f]{64}$/);
  assert.notEqual(identifierDigest, 'owner@example.com');
  assert.notEqual(ipDigest, '192.0.2.10');
  assert.equal(
    identifierDigest,
    createRateLimitKeyDigest('IDENTIFIER', 'owner@example.com', key),
  );
  assert.notEqual(
    identifierDigest,
    createRateLimitKeyDigest('IP', 'owner@example.com', key),
  );
  assert.throws(() => createRateLimitKeyDigest('IP', '192.0.2.10', Buffer.alloc(31)));
});
