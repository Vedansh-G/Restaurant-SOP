import { createPrivateKey, createPublicKey, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { ConfigurationError } from '../../config/env.ts';

export interface AuthConfig {
  jwtPrivateKey: KeyObject;
  jwtPublicKey: KeyObject;
  issuer: string;
  audience: string;
  rateLimitKey: Buffer;
  csrfKey: Buffer;
  allowedOrigins: ReadonlySet<string>;
  argon2: { memory: number; passes: number; parallelism: number };
  trustProxy: boolean;
}

const secretKey = z.string().refine(
  (value) => /^[A-Za-z0-9_-]+$/.test(value) && Buffer.from(value, 'base64url').byteLength >= 32,
  'must be at least 32 random bytes, base64url encoded',
);

const origins = z.string().min(1).transform((value, context) => {
  const result = new Set<string>();
  for (const item of value.split(',').map((part) => part.trim()).filter(Boolean)) {
    let origin: string | undefined;
    try {
      origin = new URL(item).origin;
    } catch {
      origin = undefined;
    }
    if (!origin || origin === 'null' || origin !== item || !/^https?:\/\//.test(item)) {
      context.addIssue({ code: 'custom', message: 'must be a comma-separated list of exact http(s) origins, without paths or wildcards' });
      return z.NEVER;
    }
    result.add(origin);
  }
  if (result.size === 0) {
    context.addIssue({ code: 'custom', message: 'must contain at least one origin' });
    return z.NEVER;
  }
  return result;
});

const AuthEnvironmentSchema = z.object({
  AUTH_JWT_PRIVATE_KEY: z.string().min(1),
  AUTH_JWT_ISSUER: z.string().trim().min(1),
  AUTH_JWT_AUDIENCE: z.string().trim().min(1),
  AUTH_RATE_LIMIT_KEY: secretKey,
  AUTH_CSRF_KEY: secretKey,
  AUTH_ALLOWED_ORIGINS: origins,
  AUTH_ARGON2_MEMORY_KIB: z.coerce.number().int().min(19456).default(19456),
  AUTH_ARGON2_PASSES: z.coerce.number().int().min(2).max(20).default(2),
  AUTH_ARGON2_PARALLELISM: z.coerce.number().int().min(1).max(16).default(1),
  TRUST_PROXY: z.enum(['true', 'false']).default('false'),
});

/** AUTH_JWT_PRIVATE_KEY is the base64 (DER, PKCS#8) form of an Ed25519 private key. */
function parsePrivateKey(value: string): KeyObject {
  try {
    const key = createPrivateKey({ key: Buffer.from(value, 'base64'), format: 'der', type: 'pkcs8' });
    if (key.asymmetricKeyType === 'ed25519') return key;
  } catch {
    // Reported below without echoing the value.
  }
  throw new ConfigurationError('Invalid environment configuration: AUTH_JWT_PRIVATE_KEY: must be a base64-encoded PKCS#8 Ed25519 private key');
}

export function parseAuthEnvironment(environment: NodeJS.ProcessEnv | Record<string, string | undefined>): AuthConfig {
  const result = AuthEnvironmentSchema.safeParse(environment);
  if (!result.success) {
    const issues = result.error.issues.map((issue) => `${issue.path.join('.') || 'environment'}: ${issue.message}`);
    throw new ConfigurationError(`Invalid environment configuration: ${issues.join('; ')}`);
  }
  const env = result.data;
  if (env.AUTH_RATE_LIMIT_KEY === env.AUTH_CSRF_KEY) {
    throw new ConfigurationError('Invalid environment configuration: AUTH_CSRF_KEY: must differ from AUTH_RATE_LIMIT_KEY');
  }

  const jwtPrivateKey = parsePrivateKey(env.AUTH_JWT_PRIVATE_KEY);
  return {
    jwtPrivateKey,
    jwtPublicKey: createPublicKey(jwtPrivateKey),
    issuer: env.AUTH_JWT_ISSUER,
    audience: env.AUTH_JWT_AUDIENCE,
    rateLimitKey: Buffer.from(env.AUTH_RATE_LIMIT_KEY, 'base64url'),
    csrfKey: Buffer.from(env.AUTH_CSRF_KEY, 'base64url'),
    allowedOrigins: env.AUTH_ALLOWED_ORIGINS,
    argon2: {
      memory: env.AUTH_ARGON2_MEMORY_KIB,
      passes: env.AUTH_ARGON2_PASSES,
      parallelism: env.AUTH_ARGON2_PARALLELISM,
    },
    trustProxy: env.TRUST_PROXY === 'true',
  };
}
