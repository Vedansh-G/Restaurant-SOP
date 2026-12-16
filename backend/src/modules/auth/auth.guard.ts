import type { FastifyRequest } from 'fastify';
import { AppError } from '../../shared/errors/app-error.ts';
import type { AuthService } from './auth.service.ts';
import type { AuthContext, UserRole } from './auth.store.ts';

/**
 * The entry point for every protected route. Validates the bearer token, then re-reads the
 * session, account status, organization and role from the database. Pass `roles` to restrict
 * the route; outlet and record scope remain the calling service's job.
 */
export async function authenticateRequest(
  service: Pick<AuthService, 'authenticate'>,
  request: FastifyRequest,
  roles?: readonly UserRole[],
): Promise<AuthContext> {
  const match = /^Bearer\s+(\S+)$/i.exec(request.headers.authorization ?? '');
  if (!match) throw new AppError(401, 'UNAUTHENTICATED', 'Sign in again to continue.');
  const context = await service.authenticate(match[1]);
  if (roles && !roles.includes(context.role)) {
    throw new AppError(403, 'FORBIDDEN', 'You do not have access to this action.');
  }
  return context;
}
