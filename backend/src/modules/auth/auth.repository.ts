import type { PoolClient } from 'pg';

export interface ClaimedPasswordResetToken {
  organizationId: string;
  userId: string;
}

/** Call within the transaction that updates the credential and revokes sessions. */
export async function claimPasswordResetToken(
  transaction: Pick<PoolClient, 'query'>,
  tokenHash: string,
): Promise<ClaimedPasswordResetToken | null> {
  if (!/^[0-9a-f]{64}$/.test(tokenHash)) {
    throw new TypeError('Expected a SHA-256 password-reset token hash.');
  }

  const result = await transaction.query<{
    organization_id: string;
    user_id: string;
  }>(
    `UPDATE password_reset_tokens
     SET consumed_at = now()
     WHERE token_hash = $1
       AND consumed_at IS NULL
       AND revoked_at IS NULL
       AND expires_at > now()
     RETURNING organization_id, user_id`,
    [tokenHash],
  );
  const row = result.rows[0];
  return row ? { organizationId: row.organization_id, userId: row.user_id } : null;
}
