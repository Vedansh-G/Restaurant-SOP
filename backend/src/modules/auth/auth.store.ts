/**
 * Persistence contract for authentication. The PostgreSQL implementation is in
 * auth.repository.pg.ts; unit tests use an in-memory implementation.
 *
 * Lock order, for every transaction that needs more than one: user → session → refresh token.
 */

export type UserRole = 'OWNER' | 'ADMIN' | 'SUPERVISOR' | 'WORKER';
export type UserStatus = 'ACTIVE' | 'INACTIVE';
export type ClientType = 'MANAGEMENT' | 'WORKER';
export type LoginIdentifierType = 'EMAIL' | 'EMPLOYEE_ID';

export type RevocationReason =
  | 'LOGOUT'
  | 'REFRESH_REUSE'
  | 'ACCOUNT_INACTIVE'
  | 'PASSWORD_CHANGED'
  | 'PASSWORD_RESET'
  | 'ACCOUNT_SETUP';

export interface Owner {
  organizationId: string;
  userId: string;
}

export interface LoginRecord extends Owner {
  role: UserRole;
  status: UserStatus;
  identifierType: LoginIdentifierType;
  /** Null until the user has completed account setup. */
  passwordHash: string | null;
}

export interface LockedUser extends Owner {
  displayName: string;
  role: UserRole;
  status: UserStatus;
  passwordHash: string | null;
}

export interface SessionTimes {
  id: string;
  clientType: ClientType;
  idleExpiresAt: Date;
  absoluteExpiresAt: Date;
}

export interface LockedSession extends SessionTimes, Owner {
  familyId: string;
  revoked: boolean;
  expired: boolean;
}

export interface LockedRefreshToken {
  id: string;
  sessionId: string;
  consumed: boolean;
  revoked: boolean;
  expired: boolean;
}

/** What an authenticated request is allowed to know about its caller. Always read fresh. */
export interface AuthContext extends Owner {
  displayName: string;
  role: UserRole;
  session: SessionTimes;
}

export interface AuthTransaction {
  /** 'read' blocks concurrent status or password changes; 'write' is for making them. */
  lockUser(userId: string, mode: 'read' | 'write'): Promise<LockedUser | null>;
  lockSession(sessionId: string): Promise<LockedSession | null>;
  lockRefreshToken(tokenHash: string): Promise<LockedRefreshToken | null>;

  createSession(owner: Owner, clientType: ClientType): Promise<SessionTimes & { familyId: string }>;
  /** Records activity and moves the idle deadline forward, never past the absolute one. */
  touchSession(sessionId: string): Promise<SessionTimes>;
  insertRefreshToken(input: Owner & {
    sessionId: string;
    familyId: string;
    tokenHash: string;
    expiresAt: Date;
    previousTokenId: string | null;
  }): Promise<void>;
  consumeRefreshToken(tokenId: string): Promise<void>;
  /** Revokes the session and every refresh token in it. */
  revokeSession(sessionId: string, reason: RevocationReason): Promise<void>;
  revokeUserSessions(userId: string, reason: RevocationReason, exceptSessionId?: string): Promise<void>;

  setPassword(owner: Owner, passwordHash: string): Promise<void>;

  insertResetToken(owner: Owner, tokenHash: string, ttlSeconds: number): Promise<void>;
  /** Atomically consumes an open, unexpired token. Null if it cannot be used. */
  claimResetToken(tokenHash: string): Promise<Owner | null>;
  revokeResetTokens(userId: string): Promise<void>;

  insertSetupToken(owner: Owner, tokenHash: string, ttlSeconds: number, createdByUserId: string | null): Promise<Date>;
  claimSetupToken(tokenHash: string): Promise<Owner | null>;
  revokeSetupTokens(userId: string): Promise<void>;
}

export interface AuthStore {
  findLogin(normalizedIdentifier: string): Promise<LoginRecord | null>;
  findVerifiedEmailOwner(normalizedEmail: string): Promise<Owner | null>;
  findRefreshTokenOwner(tokenHash: string): Promise<(Owner & { sessionId: string }) | null>;
  findResetTokenOwner(tokenHash: string): Promise<Owner | null>;
  findSetupTokenOwner(tokenHash: string): Promise<Owner | null>;
  /** Null unless the session is unrevoked and unexpired and its user is active. */
  findAuthContext(userId: string, sessionId: string): Promise<AuthContext | null>;
  findPasswordHash(userId: string): Promise<string | null>;
  /** Commits if `work` resolves and rolls back if it throws. */
  transaction<T>(work: (tx: AuthTransaction) => Promise<T>): Promise<T>;
}
