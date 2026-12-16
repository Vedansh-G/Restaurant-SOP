import type { FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../../shared/errors/app-error.ts';
import type { AuthConfig } from './auth.config.ts';
import {
  AccountSetupCompletionRequestSchema,
  AccountSetupCompletionResponseSchema,
  AuthTokensResponseSchema,
  ClientTypeHeaderSchema,
  CsrfTokenResponseSchema,
  CurrentUserSessionResponseSchema,
  LogoutResponseSchema,
  ManagementLoginRequestSchema,
  ManagementLoginResponseSchema,
  PasswordChangeRequestSchema,
  PasswordChangeResponseSchema,
  PasswordResetCompletionRequestSchema,
  PasswordResetCompletionResponseSchema,
  PasswordResetRequestResponseSchema,
  PasswordResetRequestSchema,
  WorkerLoginRequestSchema,
  WorkerLoginResponseSchema,
} from './auth.schemas.ts';
import { authenticateRequest } from './auth.guard.ts';
import type { AuthService, IssuedSession } from './auth.service.ts';
import type { ClientType } from './auth.store.ts';
import { createCsrfToken, isValidCsrfToken } from './auth.tokens.ts';

/** Separate names, so the dashboard and the Worker app can be signed in side by side. */
export const REFRESH_COOKIE_NAMES: Record<ClientType, string> = {
  MANAGEMENT: 'sop_management_refresh',
  WORKER: 'sop_worker_refresh',
};

const COOKIE_ATTRIBUTES = 'Path=/api/v1/auth; HttpOnly; Secure; SameSite=Lax';

function setRefreshCookie(reply: FastifyReply, issued: IssuedSession): void {
  const { clientType, idleExpiresAt } = issued.body.session;
  const maxAge = Math.max(0, Math.floor((Date.parse(idleExpiresAt) - Date.now()) / 1000));
  reply.header('set-cookie', `${REFRESH_COOKIE_NAMES[clientType]}=${issued.refreshToken}; Max-Age=${maxAge}; ${COOKIE_ATTRIBUTES}`);
}

function clearRefreshCookie(reply: FastifyReply, clientType: ClientType): void {
  reply.header('set-cookie', `${REFRESH_COOKIE_NAMES[clientType]}=; Max-Age=0; ${COOKIE_ATTRIBUTES}`);
}

function readCookie(request: FastifyRequest, name: string): string | null {
  const header = request.headers.cookie;
  if (!header) return null;
  let found: string | null = null;
  for (const part of header.split(';')) {
    const separator = part.indexOf('=');
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    // Two cookies with one name means something else set one of them; trust neither.
    if (found !== null) return null;
    found = part.slice(separator + 1).trim();
  }
  return found || null;
}

function readClientType(request: FastifyRequest): ClientType {
  const parsed = ClientTypeHeaderSchema.safeParse(request.headers['x-client-type']);
  if (!parsed.success) throw new AppError(400, 'VALIDATION_ERROR', 'Request validation failed.');
  return parsed.data;
}

export function createAuthController(config: AuthConfig, service: AuthService) {
  function assertAllowedOrigin(request: FastifyRequest): void {
    const { origin } = request.headers;
    if (!origin || !config.allowedOrigins.has(origin)) {
      throw new AppError(403, 'ORIGIN_NOT_ALLOWED', 'This origin is not allowed.');
    }
  }

  function requireCookieSession(request: FastifyRequest): { clientType: ClientType; refreshToken: string } {
    assertAllowedOrigin(request);
    const clientType = readClientType(request);
    const refreshToken = readCookie(request, REFRESH_COOKIE_NAMES[clientType]);
    if (!refreshToken) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in again to continue.');
    const csrf = request.headers['x-csrf-token'];
    if (typeof csrf !== 'string' || !isValidCsrfToken(config, clientType, refreshToken, csrf)) {
      throw new AppError(403, 'CSRF_FAILED', 'The request could not be verified.');
    }
    return { clientType, refreshToken };
  }

  return {
    async workerLogin(request: FastifyRequest, reply: FastifyReply) {
      assertAllowedOrigin(request);
      const body = WorkerLoginRequestSchema.parse(request.body);
      const issued = await service.login('WORKER', body.identifier, body.password, request.ip);
      setRefreshCookie(reply, issued);
      return WorkerLoginResponseSchema.parse(issued.body);
    },

    async managementLogin(request: FastifyRequest, reply: FastifyReply) {
      assertAllowedOrigin(request);
      const body = ManagementLoginRequestSchema.parse(request.body);
      const issued = await service.login('MANAGEMENT', body.email, body.password, request.ip);
      setRefreshCookie(reply, issued);
      return ManagementLoginResponseSchema.parse(issued.body);
    },

    async csrf(request: FastifyRequest) {
      const clientType = readClientType(request);
      const refreshToken = readCookie(request, REFRESH_COOKIE_NAMES[clientType]);
      if (!refreshToken) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in again to continue.');
      return CsrfTokenResponseSchema.parse({ csrfToken: createCsrfToken(config, clientType, refreshToken) });
    },

    async refresh(request: FastifyRequest, reply: FastifyReply) {
      const { clientType, refreshToken } = requireCookieSession(request);
      try {
        const issued = await service.refresh(clientType, refreshToken);
        setRefreshCookie(reply, issued);
        return AuthTokensResponseSchema.parse(issued.body);
      } catch (error) {
        if (error instanceof AppError && error.statusCode === 401) clearRefreshCookie(reply, clientType);
        throw error;
      }
    },

    async logout(request: FastifyRequest, reply: FastifyReply) {
      const { clientType, refreshToken } = requireCookieSession(request);
      await service.logout(clientType, refreshToken);
      clearRefreshCookie(reply, clientType);
      return LogoutResponseSchema.parse({ success: true });
    },

    async me(request: FastifyRequest) {
      const context = await authenticateRequest(service, request);
      return CurrentUserSessionResponseSchema.parse({
        user: { id: context.userId, displayName: context.displayName, role: context.role },
        session: {
          id: context.session.id,
          clientType: context.session.clientType,
          idleExpiresAt: context.session.idleExpiresAt.toISOString(),
          absoluteExpiresAt: context.session.absoluteExpiresAt.toISOString(),
        },
      });
    },

    async changePassword(request: FastifyRequest) {
      const context = await authenticateRequest(service, request);
      const body = PasswordChangeRequestSchema.parse(request.body);
      await service.changePassword(context, body.currentPassword, body.newPassword, request.ip);
      return PasswordChangeResponseSchema.parse({ success: true });
    },

    async requestPasswordReset(request: FastifyRequest, reply: FastifyReply) {
      const body = PasswordResetRequestSchema.parse(request.body);
      await service.requestPasswordReset(body.email, request.ip);
      reply.code(202);
      return PasswordResetRequestResponseSchema.parse({ accepted: true });
    },

    async completePasswordReset(request: FastifyRequest) {
      const body = PasswordResetCompletionRequestSchema.parse(request.body);
      await service.completePasswordReset(body.token, body.newPassword, request.ip);
      return PasswordResetCompletionResponseSchema.parse({ success: true });
    },

    async completeAccountSetup(request: FastifyRequest) {
      const body = AccountSetupCompletionRequestSchema.parse(request.body);
      await service.completeAccountSetup(body.token, body.newPassword, request.ip);
      return AccountSetupCompletionResponseSchema.parse({ success: true });
    },
  };
}
