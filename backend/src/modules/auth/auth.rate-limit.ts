import type { Pool } from 'pg';
import { AppError } from '../../shared/errors/app-error.ts';
import { createRateLimitKeyDigest, type RateLimitSubjectType } from './auth.crypto.ts';

/**
 * PostgreSQL-backed progressive delay, shared by every API instance.
 *
 * An attempt is counted *before* the expensive or secret-dependent work runs, in one atomic
 * upsert, so parallel requests cannot all slip past the check. A successful attempt is then
 * forgiven. There is no permanent lockout: delays are capped and counters expire.
 */

export interface RateLimitRule {
  /** Attempts allowed before delays start. */
  freeAttempts: number;
  maxDelaySeconds: number;
}

export const RATE_LIMIT_RULES: Record<RateLimitSubjectType, RateLimitRule> = {
  IDENTIFIER: { freeAttempts: 5, maxDelaySeconds: 900 },
  // Higher, because a whole outlet usually shares one public IP.
  IP: { freeAttempts: 30, maxDelaySeconds: 900 },
};

/** A bucket untouched for this long starts again from zero. */
export const RATE_LIMIT_WINDOW_SECONDS = 3600;

export interface RateLimitSubject {
  type: RateLimitSubjectType;
  value: string;
}

export interface RateLimiter {
  /** Counts one attempt against every subject, or throws a 429 if any of them is delayed. */
  consume(subjects: RateLimitSubject[]): Promise<void>;
  /** Called after a successful attempt. */
  forgive(subjects: RateLimitSubject[]): Promise<void>;
}

export class RateLimitedError extends AppError {
  public readonly retryAfterSeconds: number;

  constructor(retryAfterSeconds: number) {
    super(429, 'RATE_LIMITED', 'Too many attempts. Try again later.');
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

const CONSUME_SQL = `
  INSERT INTO auth_rate_limit_buckets AS bucket (type, key_digest, window_started_at, failure_count, updated_at)
  VALUES ($1, $2, now(), 1, now())
  ON CONFLICT (type, key_digest) DO UPDATE SET
    window_started_at = CASE
      WHEN bucket.updated_at < now() - make_interval(secs => $3::int) THEN now()
      ELSE bucket.window_started_at
    END,
    failure_count = CASE
      WHEN bucket.updated_at < now() - make_interval(secs => $3::int) THEN 1
      ELSE bucket.failure_count + 1
    END,
    delay_until = CASE
      WHEN bucket.updated_at < now() - make_interval(secs => $3::int) THEN NULL
      WHEN bucket.failure_count + 1 > $4::int THEN now() + make_interval(secs => least(
        $5::double precision,
        power(2::double precision, least(bucket.failure_count - $4::int, 30))
      ))
      ELSE NULL
    END,
    updated_at = greatest(now(), bucket.window_started_at)
  WHERE bucket.delay_until IS NULL OR bucket.delay_until <= now()
  RETURNING 1`;

const RETRY_AFTER_SQL = `
  SELECT greatest(1, ceil(extract(epoch FROM delay_until - now())))::int AS seconds
  FROM auth_rate_limit_buckets
  WHERE type = $1 AND key_digest = $2`;

export function createPostgresRateLimiter(pool: Pick<Pool, 'query'>, key: Uint8Array): RateLimiter {
  const digest = (subject: RateLimitSubject) => createRateLimitKeyDigest(subject.type, subject.value, key);

  return {
    async consume(subjects) {
      for (const subject of subjects) {
        const rule = RATE_LIMIT_RULES[subject.type];
        const values = [subject.type, digest(subject)];
        const result = await pool.query(CONSUME_SQL, [
          ...values, RATE_LIMIT_WINDOW_SECONDS, rule.freeAttempts, rule.maxDelaySeconds,
        ]);
        if (result.rowCount === 0) {
          const retry = await pool.query<{ seconds: number | null }>(RETRY_AFTER_SQL, values);
          throw new RateLimitedError(retry.rows[0]?.seconds ?? 1);
        }
      }
    },

    async forgive(subjects) {
      for (const subject of subjects) {
        if (subject.type === 'IDENTIFIER') {
          await pool.query(
            'DELETE FROM auth_rate_limit_buckets WHERE type = $1 AND key_digest = $2',
            [subject.type, digest(subject)],
          );
        } else {
          // One success must not wipe out an address's history of failures against other accounts.
          await pool.query(
            `UPDATE auth_rate_limit_buckets
             SET failure_count = greatest(failure_count - 1, 0), delay_until = NULL
             WHERE type = $1 AND key_digest = $2`,
            [subject.type, digest(subject)],
          );
        }
      }
    },
  };
}
