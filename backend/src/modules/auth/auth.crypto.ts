import { createHash, createHmac, randomBytes } from 'node:crypto';
import { normalizeLoginIdentifier } from './auth.schemas.ts';

const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export type RateLimitSubjectType = 'IP' | 'IDENTIFIER';

export function createOpaqueToken(): string {
  return randomBytes(32).toString('base64url');
}

export function hashOpaqueToken(token: string): string {
  if (!OPAQUE_TOKEN_PATTERN.test(token)) {
    throw new TypeError('Expected a 32-byte base64url opaque token.');
  }
  return createHash('sha256').update(token, 'utf8').digest('hex');
}

export function createRateLimitKeyDigest(
  type: RateLimitSubjectType,
  subject: string,
  key: Uint8Array,
): string {
  if (subject.length === 0) throw new TypeError('Rate-limit subject must not be empty.');
  if (key.byteLength < 32) throw new TypeError('Rate-limit HMAC key must contain at least 32 bytes.');

  const normalizedSubject = type === 'IDENTIFIER' ? normalizeLoginIdentifier(subject) : subject;
  return createHmac('sha256', key)
    .update(type, 'utf8')
    .update('\0', 'utf8')
    .update(normalizedSubject, 'utf8')
    .digest('hex');
}
