/**
 * End-to-end HTTP tests of the auth module (routes, controller, service, tokens, cookies) with an
 * in-memory AuthStore. No database is used; the PostgreSQL store has its own gated test.
 */
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, randomUUID } from 'node:crypto';
import test from 'node:test';
import { buildApp } from '../src/app.ts';
import { parseEnvironment } from '../src/config/env.ts';
import type { AuthConfig } from '../src/modules/auth/auth.config.ts';
import { hashPassword } from '../src/modules/auth/auth.password.ts';
import { RateLimitedError, type RateLimiter } from '../src/modules/auth/auth.rate-limit.ts';
import { createAuthService } from '../src/modules/auth/auth.service.ts';
import type {
  AuthStore,
  AuthTransaction,
  ClientType,
  LoginIdentifierType,
  UserRole,
  UserStatus,
} from '../src/modules/auth/auth.store.ts';

const ORIGIN = 'http://localhost:3100';
const PASSWORD = 'tandoor before noon';

interface State {
  users: Map<string, { organizationId: string; displayName: string; role: UserRole; status: UserStatus; passwordHash: string | null }>;
  identifiers: Map<string, { userId: string; type: LoginIdentifierType; verified: boolean }>;
  sessions: Map<string, { userId: string; clientType: ClientType; familyId: string; idle: number; absolute: number; revoked: string | null }>;
  refreshTokens: Map<string, { id: string; sessionId: string; expires: number; consumed: boolean; revoked: boolean }>;
  oneTimeTokens: Map<string, { kind: 'reset' | 'setup'; userId: string; expires: number; consumed: boolean; revoked: boolean }>;
}

const HOUR = 3_600_000;
const LIMITS = { MANAGEMENT: { idle: 12 * HOUR, absolute: 7 * 24 * HOUR }, WORKER: { idle: 7 * 24 * HOUR, absolute: 30 * 24 * HOUR } };

function createMemoryStore(clock: { now: number }) {
  let state: State = { users: new Map(), identifiers: new Map(), sessions: new Map(), refreshTokens: new Map(), oneTimeTokens: new Map() };
  const owner = (userId: string) => ({ organizationId: state.users.get(userId)!.organizationId, userId });
  const times = (id: string) => {
    const s = state.sessions.get(id)!;
    return { id, clientType: s.clientType, idleExpiresAt: new Date(s.idle), absoluteExpiresAt: new Date(s.absolute) };
  };
  const findOneTime = (kind: 'reset' | 'setup', hash: string) => {
    const t = state.oneTimeTokens.get(hash);
    return t && t.kind === kind && !t.consumed && !t.revoked && t.expires > clock.now ? t : null;
  };
  const claim = (kind: 'reset' | 'setup', hash: string) => {
    const t = findOneTime(kind, hash);
    if (!t) return null;
    t.consumed = true;
    return owner(t.userId);
  };
  const revokeOneTime = (kind: 'reset' | 'setup', userId: string) => {
    for (const t of state.oneTimeTokens.values()) if (t.kind === kind && t.userId === userId && !t.consumed) t.revoked = true;
  };

  const tx: AuthTransaction = {
    async lockUser(userId) {
      const user = state.users.get(userId);
      return user ? { ...user, userId } : null;
    },
    async lockSession(id) {
      const s = state.sessions.get(id);
      return s ? { ...times(id), ...owner(s.userId), familyId: s.familyId, revoked: s.revoked !== null, expired: s.idle <= clock.now || s.absolute <= clock.now } : null;
    },
    async lockRefreshToken(hash) {
      const t = state.refreshTokens.get(hash);
      return t ? { id: t.id, sessionId: t.sessionId, consumed: t.consumed, revoked: t.revoked, expired: t.expires <= clock.now } : null;
    },
    async createSession(who, clientType) {
      const id = randomUUID();
      const familyId = randomUUID();
      state.sessions.set(id, { userId: who.userId, clientType, familyId, idle: clock.now + LIMITS[clientType].idle, absolute: clock.now + LIMITS[clientType].absolute, revoked: null });
      return { ...times(id), familyId };
    },
    async touchSession(id) {
      const s = state.sessions.get(id)!;
      s.idle = Math.min(clock.now + LIMITS[s.clientType].idle, s.absolute);
      return times(id);
    },
    async insertRefreshToken(input) {
      state.refreshTokens.set(input.tokenHash, { id: randomUUID(), sessionId: input.sessionId, expires: input.expiresAt.getTime(), consumed: false, revoked: false });
    },
    async consumeRefreshToken(id) {
      for (const t of state.refreshTokens.values()) if (t.id === id) t.consumed = true;
    },
    async revokeSession(id, reason) {
      const s = state.sessions.get(id)!;
      s.revoked ??= reason;
      for (const t of state.refreshTokens.values()) if (t.sessionId === id) t.revoked = true;
    },
    async revokeUserSessions(userId, reason, except) {
      for (const [id, s] of state.sessions) if (s.userId === userId && id !== except) await tx.revokeSession(id, reason);
    },
    async setPassword(who, passwordHash) {
      state.users.get(who.userId)!.passwordHash = passwordHash;
    },
    async insertResetToken(who, hash, ttl) {
      state.oneTimeTokens.set(hash, { kind: 'reset', userId: who.userId, expires: clock.now + ttl * 1000, consumed: false, revoked: false });
    },
    async claimResetToken(hash) {
      return claim('reset', hash);
    },
    async revokeResetTokens(userId) {
      revokeOneTime('reset', userId);
    },
    async insertSetupToken(who, hash, ttl) {
      const expires = clock.now + ttl * 1000;
      state.oneTimeTokens.set(hash, { kind: 'setup', userId: who.userId, expires, consumed: false, revoked: false });
      return new Date(expires);
    },
    async claimSetupToken(hash) {
      return claim('setup', hash);
    },
    async revokeSetupTokens(userId) {
      revokeOneTime('setup', userId);
    },
  };

  const store: AuthStore = {
    async findLogin(identifier) {
      const found = state.identifiers.get(identifier);
      if (!found) return null;
      const user = state.users.get(found.userId)!;
      return { ...owner(found.userId), role: user.role, status: user.status, identifierType: found.type, passwordHash: user.passwordHash };
    },
    async findVerifiedEmailOwner(email) {
      const found = state.identifiers.get(email);
      if (!found || found.type !== 'EMAIL' || !found.verified || state.users.get(found.userId)!.status !== 'ACTIVE') return null;
      return owner(found.userId);
    },
    async findRefreshTokenOwner(hash) {
      const t = state.refreshTokens.get(hash);
      return t ? { ...owner(state.sessions.get(t.sessionId)!.userId), sessionId: t.sessionId } : null;
    },
    async findResetTokenOwner(hash) {
      const t = findOneTime('reset', hash);
      return t ? owner(t.userId) : null;
    },
    async findSetupTokenOwner(hash) {
      const t = findOneTime('setup', hash);
      return t ? owner(t.userId) : null;
    },
    async findAuthContext(userId, sessionId) {
      const s = state.sessions.get(sessionId);
      const user = state.users.get(userId);
      if (!s || !user || s.userId !== userId || s.revoked || s.idle <= clock.now || s.absolute <= clock.now || user.status !== 'ACTIVE') return null;
      return { ...owner(userId), displayName: user.displayName, role: user.role, session: times(sessionId) };
    },
    async findPasswordHash(userId) {
      return state.users.get(userId)?.passwordHash ?? null;
    },
    async transaction(work) {
      const snapshot = structuredClone(state);
      try {
        return await work(tx);
      } catch (error) {
        state = snapshot;
        throw error;
      }
    },
  };

  return { store, state: () => state };
}

const keys = generateKeyPairSync('ed25519');
const config: AuthConfig = {
  jwtPrivateKey: keys.privateKey,
  jwtPublicKey: keys.publicKey,
  issuer: 'test-issuer',
  audience: 'test-audience',
  rateLimitKey: randomBytes(32),
  csrfKey: randomBytes(32),
  allowedOrigins: new Set([ORIGIN]),
  argon2: { memory: 1024, passes: 1, parallelism: 1 },
  trustProxy: false,
};

async function setup(options: { rateLimiter?: RateLimiter; logs?: string[] } = {}) {
  const clock = { now: Date.now() };
  const memory = createMemoryStore(clock);
  const mail: { email: string; token: string }[] = [];
  const service = createAuthService({
    config,
    store: memory.store,
    rateLimiter: options.rateLimiter ?? { consume: async () => {}, forgive: async () => {} },
    mailer: { sendPasswordReset: async (email, token) => void mail.push({ email, token }) },
  });
  const app = buildApp({
    config: parseEnvironment({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://localhost/restaurant_sop_test',
      LOG_LEVEL: options.logs ? 'trace' : 'silent',
    }),
    databaseHealthCheck: async () => {},
    auth: { config, service },
    ...(options.logs ? { logDestination: { write: (line: string) => void options.logs!.push(line) } } : {}),
  });
  await app.ready();

  const organizationId = randomUUID();
  const passwordHash = await hashPassword(PASSWORD, config.argon2);
  function addUser(identifier: string, role: UserRole, extra: { status?: UserStatus; verified?: boolean; noPassword?: boolean; type?: LoginIdentifierType } = {}) {
    const id = randomUUID();
    memory.state().users.set(id, { organizationId, displayName: identifier, role, status: extra.status ?? 'ACTIVE', passwordHash: extra.noPassword ? null : passwordHash });
    memory.state().identifiers.set(identifier, { userId: id, type: extra.type ?? (identifier.includes('@') ? 'EMAIL' : 'EMPLOYEE_ID'), verified: extra.verified ?? false });
    return id;
  }

  const post = (path: string, body: unknown, headers: Record<string, string> = {}) => app.inject({
    method: 'POST',
    url: `/api/v1/auth${path}`,
    headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
    payload: body === undefined ? '{}' : JSON.stringify(body),
  });
  const login = (email = 'owner@example.com', password = PASSWORD) => post('/management/login', { email, password });
  const workerLogin = (identifier: string, password = PASSWORD) => post('/worker/login', { identifier, password });
  const cookieOf = (response: { headers: Record<string, unknown> }) => String(response.headers['set-cookie']).split(';')[0];
  const csrfFor = async (cookie: string, client: ClientType) => {
    const response = await app.inject({ method: 'GET', url: '/api/v1/auth/csrf', headers: { cookie, 'x-client-type': client } });
    assert.equal(response.statusCode, 200);
    return response.json().csrfToken as string;
  };
  const cookiePost = async (path: '/refresh' | '/logout', cookie: string, client: ClientType = 'MANAGEMENT') => app.inject({
    method: 'POST',
    url: `/api/v1/auth${path}`,
    headers: { origin: ORIGIN, cookie, 'x-client-type': client, 'x-csrf-token': await csrfFor(cookie, client) },
  });
  const me = (accessToken: string) => app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${accessToken}` } });

  return { app, clock, memory, mail, service, addUser, post, login, workerLogin, cookieOf, csrfFor, cookiePost, me };
}

test('management login returns an access token in JSON and the refresh token only in a secure cookie', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');

  const response = await h.login('  OWNER@example.com ');
  assert.equal(response.statusCode, 200);
  const cookie = String(response.headers['set-cookie']);
  assert.match(cookie, /^sop_management_refresh=[A-Za-z0-9_-]{43}; Max-Age=\d+; Path=\/api\/v1\/auth; HttpOnly; Secure; SameSite=Lax$/);
  assert.equal(response.body.includes(h.cookieOf(response).split('=')[1]), false);
  assert.equal(response.headers['cache-control'], 'no-store');
  assert.equal(response.json().user.role, 'OWNER');

  const me = await h.me(response.json().accessToken);
  assert.equal(me.statusCode, 200);
  assert.equal(me.json().session.clientType, 'MANAGEMENT');
});

test('a Worker signs in with an Employee ID and gets a Worker session', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('emp-1001', 'WORKER');

  const response = await h.workerLogin(' EMP-1001 ');
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().session.clientType, 'WORKER');
  assert.match(String(response.headers['set-cookie']), /^sop_worker_refresh=/);
});

test('every kind of login failure is the same 401', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');
  h.addUser('gone@example.com', 'ADMIN', { status: 'INACTIVE' });
  h.addUser('invited@example.com', 'ADMIN', { noPassword: true });
  h.addUser('worker@example.com', 'WORKER');
  h.addUser('emp-2002', 'SUPERVISOR');

  const responses = await Promise.all([
    h.login('owner@example.com', 'the wrong password'),
    h.login('nobody@example.com'),
    h.login('gone@example.com'),
    h.login('invited@example.com'),
    h.login('worker@example.com'),
    h.workerLogin('owner@example.com'),
    h.workerLogin('emp-2002'),
  ]);
  for (const response of responses) {
    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.json().error, { code: 'INVALID_CREDENTIALS', message: 'Incorrect sign-in details.' });
    assert.equal(response.headers['set-cookie'], undefined);
  }
  assert.equal(h.memory.state().sessions.size, 0);
});

test('refresh rotates the token, and replaying the old one revokes the whole session', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');

  const first = h.cookieOf(await h.login());
  const rotated = await h.cookiePost('/refresh', first);
  assert.equal(rotated.statusCode, 200);
  const second = h.cookieOf(rotated);
  assert.notEqual(second, first);
  assert.equal((await h.me(rotated.json().accessToken)).statusCode, 200);

  const replay = await h.cookiePost('/refresh', first);
  assert.equal(replay.statusCode, 401);
  assert.match(String(replay.headers['set-cookie']), /Max-Age=0/);
  assert.deepEqual([...h.memory.state().sessions.values()].map((s) => s.revoked), ['REFRESH_REUSE']);

  assert.equal((await h.cookiePost('/refresh', second)).statusCode, 401);
  assert.equal((await h.me(rotated.json().accessToken)).statusCode, 401);
});

test('refresh is refused after the idle deadline and never extends past the absolute one', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');

  let cookie = h.cookieOf(await h.login());
  const session = [...h.memory.state().sessions.values()][0];
  const { absolute } = session;
  while (h.clock.now + 11 * HOUR < absolute) {
    h.clock.now += 11 * HOUR;
    const response = await h.cookiePost('/refresh', cookie);
    assert.equal(response.statusCode, 200);
    assert.ok(Date.parse(response.json().session.idleExpiresAt) <= absolute);
    cookie = h.cookieOf(response);
  }
  h.clock.now = absolute;
  assert.equal((await h.cookiePost('/refresh', cookie)).statusCode, 401);

  h.clock.now = Date.now();
  const idle = h.cookieOf(await h.login());
  h.clock.now += 12 * HOUR;
  assert.equal((await h.cookiePost('/refresh', idle)).statusCode, 401);
});

test('a deactivated user loses access immediately, on both tokens', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  const id = h.addUser('owner@example.com', 'OWNER');

  const login = await h.login();
  h.memory.state().users.get(id)!.status = 'INACTIVE';
  assert.equal((await h.me(login.json().accessToken)).statusCode, 401);
  assert.equal((await h.cookiePost('/refresh', h.cookieOf(login))).statusCode, 401);
  assert.deepEqual([...h.memory.state().sessions.values()].map((s) => s.revoked), ['ACCOUNT_INACTIVE']);
});

test('cookie-authenticated routes require an allowed origin and a matching CSRF token', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');
  const cookie = h.cookieOf(await h.login());
  const csrf = await h.csrfFor(cookie, 'MANAGEMENT');
  const good = { origin: ORIGIN, cookie, 'x-client-type': 'MANAGEMENT', 'x-csrf-token': csrf };

  for (const path of ['/refresh', '/logout']) {
    const attempt = (headers: Record<string, string>) => h.app.inject({ method: 'POST', url: `/api/v1/auth${path}`, headers });
    const { origin: _origin, ...withoutOrigin } = good;
    const { 'x-csrf-token': _csrf, ...withoutCsrf } = good;
    assert.equal((await attempt(withoutOrigin)).json().error.code, 'ORIGIN_NOT_ALLOWED');
    assert.equal((await attempt({ ...good, origin: 'https://evil.example' })).json().error.code, 'ORIGIN_NOT_ALLOWED');
    assert.equal((await attempt(withoutCsrf)).json().error.code, 'CSRF_FAILED');
    assert.equal((await attempt({ ...good, 'x-csrf-token': 'wrong' })).json().error.code, 'CSRF_FAILED');
    assert.equal((await attempt({ ...good, cookie: `${cookie}; ${cookie}` })).statusCode, 401);
  }
  assert.deepEqual([...h.memory.state().sessions.values()].map((s) => s.revoked), [null]);
  assert.equal((await h.cookiePost('/refresh', cookie)).statusCode, 200);
});

test('login also refuses a foreign origin, so another site cannot plant a session', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');
  const response = await h.post('/management/login', { email: 'owner@example.com', password: PASSWORD }, { origin: 'https://evil.example' });
  assert.equal(response.statusCode, 403);
  assert.equal(h.memory.state().sessions.size, 0);
});

test('a refresh cookie cannot be used as the other client type', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');
  const value = h.cookieOf(await h.login()).split('=')[1];
  assert.equal((await h.cookiePost('/refresh', `sop_worker_refresh=${value}`, 'WORKER')).statusCode, 401);
  assert.deepEqual([...h.memory.state().sessions.values()].map((s) => s.revoked), [null]);
});

test('logout revokes the current session only', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');
  const phone = await h.login();
  const laptop = await h.login();

  const response = await h.cookiePost('/logout', h.cookieOf(phone));
  assert.equal(response.statusCode, 200);
  assert.match(String(response.headers['set-cookie']), /Max-Age=0/);
  assert.equal((await h.me(phone.json().accessToken)).statusCode, 401);
  assert.equal((await h.me(laptop.json().accessToken)).statusCode, 200);
});

test('password change checks the current password, keeps this session and revokes the others', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');
  const here = await h.login();
  const elsewhere = await h.login();
  const headers = { authorization: `Bearer ${here.json().accessToken}` };

  const wrong = await h.post('/password/change', { currentPassword: 'not it at all', newPassword: 'biryani after dark' }, headers);
  assert.equal(wrong.statusCode, 403);
  assert.equal(wrong.json().error.code, 'INVALID_CURRENT_PASSWORD');

  const changed = await h.post('/password/change', { currentPassword: PASSWORD, newPassword: 'biryani after dark' }, headers);
  assert.equal(changed.statusCode, 200);
  assert.equal((await h.me(here.json().accessToken)).statusCode, 200);
  assert.equal((await h.me(elsewhere.json().accessToken)).statusCode, 401);
  assert.equal((await h.login()).statusCode, 401);
  assert.equal((await h.login('owner@example.com', 'biryani after dark')).statusCode, 200);
});

test('password change requires a bearer token', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  const response = await h.post('/password/change', { currentPassword: PASSWORD, newPassword: 'biryani after dark' });
  assert.equal(response.statusCode, 401);
});

test('account setup sets the first password once; a weak attempt does not burn the link', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  const id = h.addUser('invited@example.com', 'ADMIN', { noPassword: true });
  const { token } = await h.service.issueAccountSetupToken(id, null);

  const weak = await h.post('/setup/complete', { token, newPassword: 'password1234' });
  assert.equal(weak.statusCode, 400);
  assert.equal(weak.json().error.code, 'PASSWORD_TOO_COMMON');

  assert.equal((await h.post('/setup/complete', { token, newPassword: PASSWORD })).statusCode, 200);
  assert.equal((await h.login('invited@example.com')).statusCode, 200);

  const reused = await h.post('/setup/complete', { token, newPassword: 'another good phrase' });
  assert.equal(reused.statusCode, 400);
  assert.equal(reused.json().error.code, 'INVALID_OR_EXPIRED_TOKEN');
});

test('setup links are invalidated by reissue, expiry and deactivation, and are not reset tokens', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  const id = h.addUser('invited@example.com', 'ADMIN', { noPassword: true });
  const complete = (token: string) => h.post('/setup/complete', { token, newPassword: PASSWORD });

  const older = await h.service.issueAccountSetupToken(id, null);
  const newer = await h.service.issueAccountSetupToken(id, null);
  assert.equal((await complete(older.token)).statusCode, 400);
  assert.equal((await h.post('/password/reset/complete', { token: newer.token, newPassword: PASSWORD })).statusCode, 400);
  assert.equal((await complete('not-a-token')).statusCode, 400);

  h.clock.now += 73 * HOUR;
  assert.equal((await complete(newer.token)).statusCode, 400);

  const last = await h.service.issueAccountSetupToken(id, null);
  h.memory.state().users.get(id)!.status = 'INACTIVE';
  assert.equal((await complete(last.token)).statusCode, 400);
  await assert.rejects(h.service.issueAccountSetupToken(id, null), { code: 'USER_NOT_ACTIVE' });
});

test('password reset answers identically for unknown and unverified addresses and mails neither', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('unverified@example.com', 'ADMIN');
  for (const email of ['unverified@example.com', 'nobody@example.com']) {
    const response = await h.post('/password/reset/request', { email });
    assert.equal(response.statusCode, 202);
    assert.deepEqual(response.json(), { accepted: true });
  }
  assert.equal(h.mail.length, 0);
  assert.equal(h.memory.state().oneTimeTokens.size, 0);
});

test('password reset is single use and revokes every session', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER', { verified: true });
  const one = await h.login();
  const two = await h.login();

  assert.equal((await h.post('/password/reset/request', { email: 'owner@example.com' })).statusCode, 202);
  assert.equal(h.mail.length, 1);
  const { token } = h.mail[0];

  assert.equal((await h.post('/password/reset/complete', { token, newPassword: 'biryani after dark' })).statusCode, 200);
  assert.equal((await h.me(one.json().accessToken)).statusCode, 401);
  assert.equal((await h.me(two.json().accessToken)).statusCode, 401);
  assert.equal((await h.post('/password/reset/complete', { token, newPassword: 'yet another phrase' })).statusCode, 400);
});

test('a reset link expires after thirty minutes', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER', { verified: true });
  await h.post('/password/reset/request', { email: 'owner@example.com' });
  h.clock.now += 31 * 60_000;
  assert.equal((await h.post('/password/reset/complete', { token: h.mail[0].token, newPassword: 'biryani after dark' })).statusCode, 400);
});

test('a rate-limited request gets 429 with Retry-After and never reaches the account lookup', async (t) => {
  const h = await setup({
    rateLimiter: {
      consume: async () => {
        throw new RateLimitedError(30);
      },
      forgive: async () => {},
    },
  });
  t.after(() => h.app.close());
  h.memory.store.findLogin = async () => assert.fail('the store must not be read');

  const response = await h.login();
  assert.equal(response.statusCode, 429);
  assert.equal(response.headers['retry-after'], '30');
  assert.equal(response.json().error.code, 'RATE_LIMITED');
});

test('login counts against both the IP and the identifier, and only success is forgiven', async (t) => {
  const calls: string[] = [];
  const h = await setup({
    rateLimiter: {
      consume: async (subjects) => void calls.push(`consume:${subjects.map((s) => s.type).join('+')}`),
      forgive: async (subjects) => void calls.push(`forgive:${subjects.map((s) => s.type).join('+')}`),
    },
  });
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER');

  await h.login('owner@example.com', 'the wrong password');
  assert.deepEqual(calls, ['consume:IP+IDENTIFIER']);
  await h.login();
  assert.deepEqual(calls, ['consume:IP+IDENTIFIER', 'consume:IP+IDENTIFIER', 'forgive:IP+IDENTIFIER']);
});

test('CORS headers are granted to allowed origins only', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  const preflight = (origin: string) => h.app.inject({
    method: 'OPTIONS',
    url: '/api/v1/auth/refresh',
    headers: { origin, 'access-control-request-method': 'POST' },
  });

  const allowed = await preflight(ORIGIN);
  assert.equal(allowed.statusCode, 204);
  assert.equal(allowed.headers['access-control-allow-origin'], ORIGIN);
  assert.equal(allowed.headers['access-control-allow-credentials'], 'true');
  assert.equal((await preflight('https://evil.example')).headers['access-control-allow-origin'], undefined);
});

test('malformed, oversized and over-privileged bodies are client errors', async (t) => {
  const h = await setup();
  t.after(() => h.app.close());
  const raw = (payload: string, contentType = 'application/json') => h.app.inject({
    method: 'POST',
    url: '/api/v1/auth/management/login',
    headers: { origin: ORIGIN, 'content-type': contentType },
    payload,
  });

  assert.equal((await raw('{"email":')).statusCode, 400);
  assert.equal((await raw(JSON.stringify({ email: 'a@b.co', password: 'x'.repeat(20_000) }))).statusCode, 413);
  assert.equal((await raw('<x/>', 'application/xml')).statusCode, 415);
  assert.equal((await h.post('/management/login', { email: 'a@b.co', password: 'x', role: 'OWNER' })).statusCode, 400);
});

test('passwords, tokens and reset secrets never appear in logs', async (t) => {
  const logs: string[] = [];
  const h = await setup({ logs });
  t.after(() => h.app.close());
  h.addUser('owner@example.com', 'OWNER', { verified: true });

  const login = await h.login();
  assert.equal(login.statusCode, 200);
  const cookie = h.cookieOf(login);
  const csrf = await h.csrfFor(cookie, 'MANAGEMENT');
  const refreshed = await h.cookiePost('/refresh', cookie);
  await h.cookiePost('/refresh', cookie);
  await h.me(login.json().accessToken);
  await h.post('/password/reset/request', { email: 'owner@example.com' });
  await h.post('/password/reset/complete', { token: h.mail[0].token, newPassword: 'biryani after dark' });

  h.memory.store.findLogin = async () => {
    throw new Error(`driver failure mentioning ${PASSWORD}`);
  };
  assert.equal((await h.login()).statusCode, 500);

  const output = logs.join('');
  assert.ok(output.length > 0, 'expected log output to inspect');
  for (const secret of [
    PASSWORD, 'biryani after dark', h.mail[0].token, csrf,
    cookie.split('=')[1], h.cookieOf(refreshed).split('=')[1],
    login.json().accessToken, refreshed.json().accessToken,
  ]) {
    assert.equal(output.includes(secret), false);
  }
});
