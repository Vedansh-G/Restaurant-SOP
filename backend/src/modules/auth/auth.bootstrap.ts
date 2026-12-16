import type { Pool } from 'pg';
import { z } from 'zod';
import { createOpaqueToken, hashOpaqueToken } from './auth.crypto.ts';
import { normalizeLoginIdentifier } from './auth.schemas.ts';
import { SETUP_TOKEN_TTL_SECONDS } from './auth.service.ts';

const BootstrapInputSchema = z.object({
  organizationName: z.string().trim().min(1, 'is required'),
  ownerName: z.string().trim().min(1, 'is required'),
  ownerEmail: z.string().transform(normalizeLoginIdentifier).pipe(z.email('must be a valid email address')),
});

export interface BootstrapResult {
  organizationId: string;
  ownerId: string;
  setupToken: string;
  expiresAt: Date;
}

export class BootstrapError extends Error {}

/**
 * Creates an organization, its Owner and the Owner's one-time setup token in one transaction.
 * For operators only: it is reachable from the CLI and from no HTTP route. The operator vouches
 * for the email address, so it is stored as verified.
 */
export async function bootstrapOrganization(
  pool: Pick<Pool, 'connect'>,
  input: { organizationName: string; ownerName: string; ownerEmail: string },
): Promise<BootstrapResult> {
  const parsed = BootstrapInputSchema.safeParse(input);
  if (!parsed.success) {
    throw new BootstrapError(parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('; '));
  }
  const { organizationName, ownerName, ownerEmail } = parsed.data;
  const setupToken = createOpaqueToken();

  const client = await pool.connect();
  let broken = false;
  try {
    await client.query('BEGIN');
    const organization = await client.query<{ id: string }>(
      'INSERT INTO organizations (name) VALUES ($1) RETURNING id',
      [organizationName],
    );
    const organizationId = organization.rows[0].id;
    const owner = await client.query<{ id: string }>(
      `INSERT INTO users (organization_id, display_name, role) VALUES ($1, $2, 'OWNER') RETURNING id`,
      [organizationId, ownerName],
    );
    const ownerId = owner.rows[0].id;
    await client.query(
      `INSERT INTO user_login_identifiers (organization_id, user_id, type, normalized_identifier, verified_at)
       VALUES ($1, $2, 'EMAIL', $3, now())`,
      [organizationId, ownerId, ownerEmail],
    );
    const token = await client.query<{ expires_at: Date }>(
      `INSERT INTO account_setup_tokens (organization_id, user_id, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(secs => $4::int)) RETURNING expires_at`,
      [organizationId, ownerId, hashOpaqueToken(setupToken), SETUP_TOKEN_TTL_SECONDS],
    );
    await client.query('COMMIT');
    return { organizationId, ownerId, setupToken, expiresAt: token.rows[0].expires_at };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {
      broken = true;
    });
    if ((error as { code?: string }).code === '23505') {
      throw new BootstrapError('That email address already belongs to an account. Nothing was created.');
    }
    throw error;
  } finally {
    client.release(broken);
  }
}
