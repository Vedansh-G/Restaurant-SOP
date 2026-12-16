import { createHmac, randomUUID, sign, timingSafeEqual, verify } from 'node:crypto';
import { z } from 'zod';
import type { AuthConfig } from './auth.config.ts';

export const ACCESS_TOKEN_TTL_SECONDS = 600;

type ClientType = 'MANAGEMENT' | 'WORKER';

const HEADER = Buffer.from(JSON.stringify({ alg: 'EdDSA', typ: 'JWT' })).toString('base64url');

const ClaimsSchema = z.object({
  sub: z.string().uuid(),
  sid: z.string().uuid(),
  iss: z.string(),
  aud: z.string(),
  iat: z.number().int(),
  exp: z.number().int(),
  jti: z.string().uuid(),
}).strict();

export type AccessTokenClaims = z.infer<typeof ClaimsSchema>;

export function signAccessToken(
  config: AuthConfig,
  identity: { userId: string; sessionId: string },
  nowMs: number,
): string {
  const iat = Math.floor(nowMs / 1000);
  const claims: AccessTokenClaims = {
    sub: identity.userId,
    sid: identity.sessionId,
    iss: config.issuer,
    aud: config.audience,
    iat,
    exp: iat + ACCESS_TOKEN_TTL_SECONDS,
    jti: randomUUID(),
  };
  const body = `${HEADER}.${Buffer.from(JSON.stringify(claims)).toString('base64url')}`;
  return `${body}.${sign(null, Buffer.from(body), config.jwtPrivateKey).toString('base64url')}`;
}

/**
 * Returns the claims of a valid token, otherwise null. Only the exact header this service
 * produces is accepted, so the token cannot choose its own algorithm.
 */
export function verifyAccessToken(config: AuthConfig, token: string, nowMs: number): AccessTokenClaims | null {
  if (token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== HEADER) return null;
  const [header, payload, signature] = parts;

  const signatureBytes = Buffer.from(signature, 'base64url');
  if (signatureBytes.toString('base64url') !== signature) return null;
  if (!verify(null, Buffer.from(`${header}.${payload}`), config.jwtPublicKey, signatureBytes)) return null;

  let json: unknown;
  try {
    json = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  const parsed = ClaimsSchema.safeParse(json);
  if (!parsed.success) return null;

  const claims = parsed.data;
  const now = Math.floor(nowMs / 1000);
  if (claims.iss !== config.issuer || claims.aud !== config.audience) return null;
  if (claims.exp <= now || claims.iat > now + 30 || claims.exp - claims.iat > ACCESS_TOKEN_TTL_SECONDS) return null;
  return claims;
}

/** The CSRF token is bound to one refresh token and client type, so it rotates with the session. */
export function createCsrfToken(config: AuthConfig, clientType: ClientType, refreshToken: string): string {
  return createHmac('sha256', config.csrfKey)
    .update(clientType, 'utf8')
    .update('\0', 'utf8')
    .update(refreshToken, 'utf8')
    .digest('base64url');
}

export function isValidCsrfToken(config: AuthConfig, clientType: ClientType, refreshToken: string, candidate: string): boolean {
  const expected = Buffer.from(createCsrfToken(config, clientType, refreshToken));
  const actual = Buffer.from(candidate);
  return actual.byteLength === expected.byteLength && timingSafeEqual(actual, expected);
}
