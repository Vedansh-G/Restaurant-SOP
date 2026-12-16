import { AppError } from '../../shared/errors/app-error.ts';
import type { AuthConfig } from './auth.config.ts';
import { createOpaqueToken, hashOpaqueToken } from './auth.crypto.ts';
import { assertAcceptableNewPassword, hashPassword, verifyPassword } from './auth.password.ts';
import type { RateLimiter, RateLimitSubject } from './auth.rate-limit.ts';
import type { AuthTokensResponse } from './auth.schemas.ts';
import type {
  AuthContext,
  AuthStore,
  AuthTransaction,
  ClientType,
  LockedUser,
  LoginRecord,
  Owner,
  RevocationReason,
  SessionTimes,
} from './auth.store.ts';
import { ACCESS_TOKEN_TTL_SECONDS, signAccessToken, verifyAccessToken } from './auth.tokens.ts';

export const RESET_TOKEN_TTL_SECONDS = 30 * 60;
export const SETUP_TOKEN_TTL_SECONDS = 72 * 60 * 60;

/** Delivers a password-reset token to a verified address. No implementation is bundled yet. */
export interface ResetMailer {
  sendPasswordReset(email: string, token: string): Promise<void>;
}

export interface IssuedSession {
  body: AuthTokensResponse;
  /** Goes into the HttpOnly cookie only. Never into a response body or a log. */
  refreshToken: string;
}

export interface AuthService {
  login(clientType: ClientType, identifier: string, password: string, ip: string): Promise<IssuedSession>;
  refresh(clientType: ClientType, refreshToken: string): Promise<IssuedSession>;
  logout(clientType: ClientType, refreshToken: string): Promise<void>;
  authenticate(accessToken: string): Promise<AuthContext>;
  changePassword(context: AuthContext, currentPassword: string, newPassword: string, ip: string): Promise<void>;
  requestPasswordReset(email: string, ip: string): Promise<void>;
  completePasswordReset(token: string, newPassword: string, ip: string): Promise<void>;
  completeAccountSetup(token: string, newPassword: string, ip: string): Promise<void>;
  /**
   * Issues a new one-time setup link token, revoking any earlier open one. The caller is
   * responsible for deciding that the issuer is allowed to invite this user.
   */
  issueAccountSetupToken(userId: string, createdByUserId: string | null): Promise<{ token: string; expiresAt: Date }>;
}

export interface AuthServiceOptions {
  config: AuthConfig;
  store: AuthStore;
  rateLimiter: RateLimiter;
  mailer?: ResetMailer;
  /** Called when a reset email could not be sent. Receives no token or address. */
  onMailerError?: () => void;
  now?: () => number;
}

// One error object shape per outcome, so different causes are indistinguishable to the client.
const invalidCredentials = () => new AppError(401, 'INVALID_CREDENTIALS', 'Incorrect sign-in details.');
const unauthenticated = () => new AppError(401, 'UNAUTHENTICATED', 'Sign in again to continue.');
const invalidLink = () => new AppError(400, 'INVALID_OR_EXPIRED_TOKEN', 'This link is invalid or has expired.');

/** Issues a one-time setup token for an active user, revoking any earlier open one. */
export async function issueSetupToken(
  store: AuthStore,
  userId: string,
  createdByUserId: string | null,
): Promise<{ token: string; expiresAt: Date }> {
  const token = createOpaqueToken();
  const expiresAt = await store.transaction(async (tx) => {
    const user = await tx.lockUser(userId, 'write');
    if (!user || user.status !== 'ACTIVE') {
      throw new AppError(409, 'USER_NOT_ACTIVE', 'A setup link can only be issued for an active user.');
    }
    await tx.revokeSetupTokens(user.userId);
    return tx.insertSetupToken(user, hashOpaqueToken(token), SETUP_TOKEN_TTL_SECONDS, createdByUserId);
  });
  return { token, expiresAt };
}

function hashIfWellFormed(token: string): string | null {
  try {
    return hashOpaqueToken(token);
  } catch {
    return null;
  }
}

export function createAuthService(options: AuthServiceOptions): AuthService {
  const { config, store, rateLimiter } = options;
  const now = options.now ?? Date.now;

  // Verified against when there is no usable account, so that path costs the same as a real one.
  let decoyHash: Promise<string> | undefined;
  const getDecoyHash = () => (decoyHash ??= hashPassword(createOpaqueToken(), config.argon2));

  function issued(
    user: Pick<LockedUser, 'userId' | 'displayName' | 'role'>,
    session: SessionTimes,
    refreshToken: string,
  ): IssuedSession {
    return {
      refreshToken,
      body: {
        accessToken: signAccessToken(config, { userId: user.userId, sessionId: session.id }, now()),
        tokenType: 'Bearer',
        expiresIn: ACCESS_TOKEN_TTL_SECONDS,
        user: { id: user.userId, displayName: user.displayName, role: user.role },
        session: {
          id: session.id,
          clientType: session.clientType,
          idleExpiresAt: session.idleExpiresAt.toISOString(),
          absoluteExpiresAt: session.absoluteExpiresAt.toISOString(),
        },
      },
    };
  }

  function mayUseClient(record: LoginRecord, clientType: ClientType): boolean {
    if (clientType === 'WORKER') return record.role === 'WORKER';
    return record.role !== 'WORKER' && record.identifierType === 'EMAIL';
  }

  /** Shared by password reset and account setup: claim a one-time token and set the password. */
  async function setPasswordWithToken(
    token: string,
    newPassword: string,
    ip: string,
    findOwner: (hash: string) => Promise<Owner | null>,
    claim: (tx: AuthTransaction, hash: string) => Promise<Owner | null>,
    reason: RevocationReason,
  ): Promise<void> {
    const subjects: RateLimitSubject[] = [{ type: 'IP', value: ip }];
    await rateLimiter.consume(subjects);
    assertAcceptableNewPassword(newPassword);

    const tokenHash = hashIfWellFormed(token);
    const owner = tokenHash ? await findOwner(tokenHash) : null;
    if (!tokenHash || !owner) throw invalidLink();

    // Hash outside the transaction: it is slow, and no locks should be held meanwhile.
    const passwordHash = await hashPassword(newPassword, config.argon2);
    await store.transaction(async (tx) => {
      const user = await tx.lockUser(owner.userId, 'write');
      if (!user || user.status !== 'ACTIVE') throw invalidLink();
      const claimed = await claim(tx, tokenHash);
      if (!claimed || claimed.userId !== user.userId || claimed.organizationId !== user.organizationId) {
        throw invalidLink();
      }
      await tx.setPassword(owner, passwordHash);
      await tx.revokeUserSessions(user.userId, reason);
      await tx.revokeResetTokens(user.userId);
      await tx.revokeSetupTokens(user.userId);
    });
    await rateLimiter.forgive(subjects);
  }

  return {
    async login(clientType, identifier, password, ip) {
      const subjects: RateLimitSubject[] = [
        { type: 'IP', value: ip },
        { type: 'IDENTIFIER', value: identifier },
      ];
      await rateLimiter.consume(subjects);

      const record = await store.findLogin(identifier);
      const passwordMatches = await verifyPassword(password, record?.passwordHash ?? await getDecoyHash());
      if (!record || !record.passwordHash || !passwordMatches || record.status !== 'ACTIVE' || !mayUseClient(record, clientType)) {
        throw invalidCredentials();
      }

      const refreshToken = createOpaqueToken();
      const result = await store.transaction(async (tx) => {
        const user = await tx.lockUser(record.userId, 'read');
        // Deactivation or a password change may have committed while Argon2 was running.
        if (!user || user.status !== 'ACTIVE' || user.role !== record.role || user.passwordHash !== record.passwordHash) {
          throw invalidCredentials();
        }
        const session = await tx.createSession(user, clientType);
        await tx.insertRefreshToken({
          organizationId: user.organizationId,
          userId: user.userId,
          sessionId: session.id,
          familyId: session.familyId,
          tokenHash: hashOpaqueToken(refreshToken),
          expiresAt: session.idleExpiresAt,
          previousTokenId: null,
        });
        return issued(user, session, refreshToken);
      });
      await rateLimiter.forgive(subjects);
      return result;
    },

    async refresh(clientType, refreshToken) {
      const tokenHash = hashIfWellFormed(refreshToken);
      const found = tokenHash ? await store.findRefreshTokenOwner(tokenHash) : null;
      if (!tokenHash || !found) throw unauthenticated();

      const nextToken = createOpaqueToken();
      // A refusal is *returned*, not thrown: revocations made on the way must still commit.
      const result = await store.transaction(async (tx): Promise<IssuedSession | null> => {
        const user = await tx.lockUser(found.userId, 'read');
        const session = await tx.lockSession(found.sessionId);
        const token = await tx.lockRefreshToken(tokenHash);
        if (!user || !session || !token || token.sessionId !== session.id) return null;
        if (session.clientType !== clientType) return null;

        if (token.consumed) {
          await tx.revokeSession(session.id, 'REFRESH_REUSE');
          return null;
        }
        if (token.revoked || token.expired || session.revoked || session.expired) return null;
        if (user.status !== 'ACTIVE') {
          await tx.revokeSession(session.id, 'ACCOUNT_INACTIVE');
          return null;
        }

        await tx.consumeRefreshToken(token.id);
        const touched = await tx.touchSession(session.id);
        await tx.insertRefreshToken({
          organizationId: session.organizationId,
          userId: session.userId,
          sessionId: session.id,
          familyId: session.familyId,
          tokenHash: hashOpaqueToken(nextToken),
          expiresAt: touched.idleExpiresAt,
          previousTokenId: token.id,
        });
        return issued(user, touched, nextToken);
      });
      if (!result) throw unauthenticated();
      return result;
    },

    async logout(clientType, refreshToken) {
      const tokenHash = hashIfWellFormed(refreshToken);
      const found = tokenHash ? await store.findRefreshTokenOwner(tokenHash) : null;
      if (!found) return;
      await store.transaction(async (tx) => {
        const session = await tx.lockSession(found.sessionId);
        if (!session || session.clientType !== clientType) return;
        await tx.revokeSession(session.id, 'LOGOUT');
      });
    },

    async authenticate(accessToken) {
      const claims = verifyAccessToken(config, accessToken, now());
      if (!claims) throw unauthenticated();
      const context = await store.findAuthContext(claims.sub, claims.sid);
      if (!context) throw unauthenticated();
      return context;
    },

    async changePassword(context, currentPassword, newPassword, ip) {
      const subjects: RateLimitSubject[] = [
        { type: 'IP', value: ip },
        { type: 'IDENTIFIER', value: `password-change:${context.userId}` },
      ];
      await rateLimiter.consume(subjects);
      assertAcceptableNewPassword(newPassword);

      const wrongPassword = () => new AppError(403, 'INVALID_CURRENT_PASSWORD', 'Your current password is incorrect.');
      const storedHash = await store.findPasswordHash(context.userId);
      if (!storedHash || !await verifyPassword(currentPassword, storedHash)) throw wrongPassword();

      const passwordHash = await hashPassword(newPassword, config.argon2);
      await store.transaction(async (tx) => {
        const user = await tx.lockUser(context.userId, 'write');
        if (!user || user.status !== 'ACTIVE') throw unauthenticated();
        const session = await tx.lockSession(context.session.id);
        if (!session || session.revoked || session.expired || session.userId !== user.userId) throw unauthenticated();
        if (user.passwordHash !== storedHash) throw wrongPassword();
        await tx.setPassword(user, passwordHash);
        await tx.revokeUserSessions(user.userId, 'PASSWORD_CHANGED', session.id);
        await tx.revokeResetTokens(user.userId);
        await tx.revokeSetupTokens(user.userId);
      });
      await rateLimiter.forgive(subjects);
    },

    async requestPasswordReset(email, ip) {
      // Every request counts, whether or not the address exists.
      await rateLimiter.consume([
        { type: 'IP', value: ip },
        { type: 'IDENTIFIER', value: `password-reset:${email}` },
      ]);
      const { mailer } = options;
      if (!mailer) return;

      const owner = await store.findVerifiedEmailOwner(email);
      if (!owner) return;
      const token = createOpaqueToken();
      const created = await store.transaction(async (tx) => {
        const user = await tx.lockUser(owner.userId, 'write');
        if (!user || user.status !== 'ACTIVE') return false;
        await tx.revokeResetTokens(user.userId);
        await tx.insertResetToken(user, hashOpaqueToken(token), RESET_TOKEN_TTL_SECONDS);
        return true;
      });
      if (!created) return;
      // Not awaited, so the response time does not depend on the mail provider.
      void mailer.sendPasswordReset(email, token).catch(() => options.onMailerError?.());
    },

    completePasswordReset(token, newPassword, ip) {
      return setPasswordWithToken(
        token, newPassword, ip,
        (hash) => store.findResetTokenOwner(hash),
        (tx, hash) => tx.claimResetToken(hash),
        'PASSWORD_RESET',
      );
    },

    completeAccountSetup(token, newPassword, ip) {
      return setPasswordWithToken(
        token, newPassword, ip,
        (hash) => store.findSetupTokenOwner(hash),
        (tx, hash) => tx.claimSetupToken(hash),
        'ACCOUNT_SETUP',
      );
    },

    issueAccountSetupToken: (userId, createdByUserId) => issueSetupToken(store, userId, createdByUserId),
  };
}
