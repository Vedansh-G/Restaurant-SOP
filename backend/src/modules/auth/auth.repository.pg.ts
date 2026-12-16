import { and, eq, gt, isNull, ne, sql } from 'drizzle-orm';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Pool, PoolClient } from 'pg';
import {
  accountSetupTokens,
  authSessions,
  passwordCredentials,
  passwordResetTokens,
  refreshTokenRecords,
  schema,
  userLoginIdentifiers,
  users,
} from '../../database/schema.ts';
import { claimPasswordResetToken } from './auth.repository.ts';
import type { AuthStore, AuthTransaction, ClientType, Owner } from './auth.store.ts';

type Db = NodePgDatabase<typeof schema>;

const SESSION_LIMITS: Record<ClientType, { idle: string; absolute: string }> = {
  MANAGEMENT: { idle: '12 hours', absolute: '7 days' },
  WORKER: { idle: '7 days', absolute: '30 days' },
};

const interval = (value: string) => sql`${value}::interval`;
const fromNow = (seconds: number) => sql`now() + make_interval(secs => ${seconds}::int)`;

const sessionTimes = {
  id: authSessions.id,
  clientType: authSessions.clientType,
  idleExpiresAt: authSessions.idleExpiresAt,
  absoluteExpiresAt: authSessions.absoluteExpiresAt,
};

function one<T>(rows: T[], what: string): T {
  const row = rows[0];
  if (row === undefined) throw new Error(`Expected ${what} to be returned by the database.`);
  return row;
}

function createTransactionApi(db: Db, client: PoolClient): AuthTransaction {
  return {
    async lockUser(userId, mode) {
      const rows = await db
        .select({
          organizationId: users.organizationId,
          userId: users.id,
          displayName: users.displayName,
          role: users.role,
          status: users.status,
        })
        .from(users)
        .where(eq(users.id, userId))
        // NO KEY UPDATE, not UPDATE: child inserts take FOR KEY SHARE on this row and must not block.
        .for(mode === 'write' ? 'no key update' : 'share');
      const user = rows[0];
      if (!user) return null;
      // Read after the lock is held, so it reflects any password change that just committed.
      const credential = await db
        .select({ passwordHash: passwordCredentials.passwordHash })
        .from(passwordCredentials)
        .where(and(
          eq(passwordCredentials.organizationId, user.organizationId),
          eq(passwordCredentials.userId, user.userId),
        ));
      return { ...user, passwordHash: credential[0]?.passwordHash ?? null };
    },

    async lockSession(sessionId) {
      const rows = await db
        .select({
          ...sessionTimes,
          organizationId: authSessions.organizationId,
          userId: authSessions.userId,
          familyId: authSessions.refreshFamilyId,
          revoked: sql<boolean>`${authSessions.revokedAt} is not null`,
          expired: sql<boolean>`${authSessions.idleExpiresAt} <= now() or ${authSessions.absoluteExpiresAt} <= now()`,
        })
        .from(authSessions)
        .where(eq(authSessions.id, sessionId))
        .for('update');
      return rows[0] ?? null;
    },

    async lockRefreshToken(tokenHash) {
      const rows = await db
        .select({
          id: refreshTokenRecords.id,
          sessionId: refreshTokenRecords.sessionId,
          consumed: sql<boolean>`${refreshTokenRecords.consumedAt} is not null`,
          revoked: sql<boolean>`${refreshTokenRecords.revokedAt} is not null`,
          expired: sql<boolean>`${refreshTokenRecords.expiresAt} <= now()`,
        })
        .from(refreshTokenRecords)
        .where(eq(refreshTokenRecords.tokenHash, tokenHash))
        .for('update');
      return rows[0] ?? null;
    },

    async createSession(owner, clientType) {
      const limits = SESSION_LIMITS[clientType];
      const rows = await db
        .insert(authSessions)
        .values({
          organizationId: owner.organizationId,
          userId: owner.userId,
          clientType,
          idleExpiresAt: sql`now() + ${interval(limits.idle)}`,
          absoluteExpiresAt: sql`now() + ${interval(limits.absolute)}`,
        })
        .returning({ ...sessionTimes, familyId: authSessions.refreshFamilyId });
      return one(rows, 'the new session');
    },

    async touchSession(sessionId) {
      const activity = sql`greatest(now(), ${authSessions.lastActivityAt})`;
      const rows = await db
        .update(authSessions)
        .set({
          lastActivityAt: activity,
          idleExpiresAt: sql`least(
            ${activity} + case ${authSessions.clientType}
              when 'MANAGEMENT' then ${interval(SESSION_LIMITS.MANAGEMENT.idle)}
              else ${interval(SESSION_LIMITS.WORKER.idle)}
            end,
            ${authSessions.absoluteExpiresAt}
          )`,
        })
        .where(eq(authSessions.id, sessionId))
        .returning(sessionTimes);
      return one(rows, 'the refreshed session');
    },

    async insertRefreshToken(input) {
      await db.insert(refreshTokenRecords).values(input);
    },

    async consumeRefreshToken(tokenId) {
      const rows = await db
        .update(refreshTokenRecords)
        .set({ consumedAt: sql`now()` })
        .where(and(
          eq(refreshTokenRecords.id, tokenId),
          isNull(refreshTokenRecords.consumedAt),
          isNull(refreshTokenRecords.revokedAt),
        ))
        .returning({ id: refreshTokenRecords.id });
      one(rows, 'the consumed refresh token');
    },

    async revokeSession(sessionId, reason) {
      await db
        .update(authSessions)
        // greatest(): now() is the transaction start, which can precede a session created meanwhile.
        .set({ revokedAt: sql`greatest(now(), ${authSessions.createdAt})`, revocationReason: reason })
        .where(and(eq(authSessions.id, sessionId), isNull(authSessions.revokedAt)));
      await db
        .update(refreshTokenRecords)
        .set({ revokedAt: sql`now()` })
        .where(and(eq(refreshTokenRecords.sessionId, sessionId), isNull(refreshTokenRecords.revokedAt)));
    },

    async revokeUserSessions(userId, reason, exceptSessionId) {
      await db
        .update(authSessions)
        .set({ revokedAt: sql`greatest(now(), ${authSessions.createdAt})`, revocationReason: reason })
        .where(and(
          eq(authSessions.userId, userId),
          isNull(authSessions.revokedAt),
          exceptSessionId ? ne(authSessions.id, exceptSessionId) : undefined,
        ));
      await db
        .update(refreshTokenRecords)
        .set({ revokedAt: sql`now()` })
        .where(and(
          eq(refreshTokenRecords.userId, userId),
          isNull(refreshTokenRecords.revokedAt),
          exceptSessionId ? ne(refreshTokenRecords.sessionId, exceptSessionId) : undefined,
        ));
    },

    async setPassword(owner, passwordHash) {
      await db
        .insert(passwordCredentials)
        .values({ ...owner, passwordHash })
        .onConflictDoUpdate({
          target: [passwordCredentials.organizationId, passwordCredentials.userId],
          set: { passwordHash, passwordChangedAt: sql`now()`, updatedAt: sql`now()` },
        });
    },

    async insertResetToken(owner, tokenHash, ttlSeconds) {
      await db.insert(passwordResetTokens).values({ ...owner, tokenHash, expiresAt: fromNow(ttlSeconds) });
    },

    claimResetToken(tokenHash) {
      return claimPasswordResetToken(client, tokenHash);
    },

    async revokeResetTokens(userId) {
      await db
        .update(passwordResetTokens)
        .set({ revokedAt: sql`now()` })
        .where(and(
          eq(passwordResetTokens.userId, userId),
          isNull(passwordResetTokens.consumedAt),
          isNull(passwordResetTokens.revokedAt),
        ));
    },

    async insertSetupToken(owner, tokenHash, ttlSeconds, createdByUserId) {
      const rows = await db
        .insert(accountSetupTokens)
        .values({ ...owner, tokenHash, createdByUserId, expiresAt: fromNow(ttlSeconds) })
        .returning({ expiresAt: accountSetupTokens.expiresAt });
      return one(rows, 'the new setup token').expiresAt;
    },

    async claimSetupToken(tokenHash) {
      const rows = await db
        .update(accountSetupTokens)
        .set({ consumedAt: sql`now()` })
        .where(and(
          eq(accountSetupTokens.tokenHash, tokenHash),
          isNull(accountSetupTokens.consumedAt),
          isNull(accountSetupTokens.revokedAt),
          gt(accountSetupTokens.expiresAt, sql`now()`),
        ))
        .returning({ organizationId: accountSetupTokens.organizationId, userId: accountSetupTokens.userId });
      return rows[0] ?? null;
    },

    async revokeSetupTokens(userId) {
      await db
        .update(accountSetupTokens)
        .set({ revokedAt: sql`now()` })
        .where(and(
          eq(accountSetupTokens.userId, userId),
          isNull(accountSetupTokens.consumedAt),
          isNull(accountSetupTokens.revokedAt),
        ));
    },
  };
}

export function createPostgresAuthStore(pool: Pool): AuthStore {
  const db: Db = drizzle(pool, { schema });

  const firstOwner = (rows: Owner[]): Owner | null => rows[0] ?? null;

  return {
    async findLogin(normalizedIdentifier) {
      const rows = await db
        .select({
          organizationId: users.organizationId,
          userId: users.id,
          role: users.role,
          status: users.status,
          identifierType: userLoginIdentifiers.type,
          passwordHash: passwordCredentials.passwordHash,
        })
        .from(userLoginIdentifiers)
        .innerJoin(users, and(
          eq(users.organizationId, userLoginIdentifiers.organizationId),
          eq(users.id, userLoginIdentifiers.userId),
        ))
        .leftJoin(passwordCredentials, and(
          eq(passwordCredentials.organizationId, users.organizationId),
          eq(passwordCredentials.userId, users.id),
        ))
        .where(eq(userLoginIdentifiers.normalizedIdentifier, normalizedIdentifier));
      return rows[0] ?? null;
    },

    async findVerifiedEmailOwner(normalizedEmail) {
      return firstOwner(await db
        .select({ organizationId: users.organizationId, userId: users.id })
        .from(userLoginIdentifiers)
        .innerJoin(users, and(
          eq(users.organizationId, userLoginIdentifiers.organizationId),
          eq(users.id, userLoginIdentifiers.userId),
        ))
        .where(and(
          eq(userLoginIdentifiers.normalizedIdentifier, normalizedEmail),
          eq(userLoginIdentifiers.type, 'EMAIL'),
          sql`${userLoginIdentifiers.verifiedAt} is not null`,
          eq(users.status, 'ACTIVE'),
        )));
    },

    async findRefreshTokenOwner(tokenHash) {
      const rows = await db
        .select({
          organizationId: refreshTokenRecords.organizationId,
          userId: refreshTokenRecords.userId,
          sessionId: refreshTokenRecords.sessionId,
        })
        .from(refreshTokenRecords)
        .where(eq(refreshTokenRecords.tokenHash, tokenHash));
      return rows[0] ?? null;
    },

    async findResetTokenOwner(tokenHash) {
      return firstOwner(await db
        .select({ organizationId: passwordResetTokens.organizationId, userId: passwordResetTokens.userId })
        .from(passwordResetTokens)
        .where(and(
          eq(passwordResetTokens.tokenHash, tokenHash),
          isNull(passwordResetTokens.consumedAt),
          isNull(passwordResetTokens.revokedAt),
          gt(passwordResetTokens.expiresAt, sql`now()`),
        )));
    },

    async findSetupTokenOwner(tokenHash) {
      return firstOwner(await db
        .select({ organizationId: accountSetupTokens.organizationId, userId: accountSetupTokens.userId })
        .from(accountSetupTokens)
        .where(and(
          eq(accountSetupTokens.tokenHash, tokenHash),
          isNull(accountSetupTokens.consumedAt),
          isNull(accountSetupTokens.revokedAt),
          gt(accountSetupTokens.expiresAt, sql`now()`),
        )));
    },

    async findAuthContext(userId, sessionId) {
      const rows = await db
        .select({
          organizationId: users.organizationId,
          userId: users.id,
          displayName: users.displayName,
          role: users.role,
          session: sessionTimes,
        })
        .from(authSessions)
        .innerJoin(users, and(
          eq(users.organizationId, authSessions.organizationId),
          eq(users.id, authSessions.userId),
        ))
        .where(and(
          eq(authSessions.id, sessionId),
          eq(authSessions.userId, userId),
          isNull(authSessions.revokedAt),
          gt(authSessions.idleExpiresAt, sql`now()`),
          gt(authSessions.absoluteExpiresAt, sql`now()`),
          eq(users.status, 'ACTIVE'),
        ));
      return rows[0] ?? null;
    },

    async findPasswordHash(userId) {
      const rows = await db
        .select({ passwordHash: passwordCredentials.passwordHash })
        .from(passwordCredentials)
        .where(eq(passwordCredentials.userId, userId));
      return rows[0]?.passwordHash ?? null;
    },

    async transaction(work) {
      const client = await pool.connect();
      let broken = false;
      try {
        await client.query('BEGIN');
        const result = await work(createTransactionApi(drizzle(client, { schema }), client));
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {
          broken = true;
        });
        throw error;
      } finally {
        client.release(broken);
      }
    },
  };
}
