import { z } from 'zod';

export const UserRoleSchema = z.enum(['OWNER', 'ADMIN', 'SUPERVISOR', 'WORKER']);
export const AuthClientTypeSchema = z.enum(['MANAGEMENT', 'WORKER']);

export const normalizeLoginIdentifier = (identifier: string): string => identifier.trim().toLowerCase();

const LoginPasswordSchema = z.string().min(1);
const NewPasswordSchema = z.string().refine(
  (password) => Array.from(password).length >= 12,
  'Password must be at least 12 characters.',
);

export const WorkerLoginRequestSchema = z.object({
  identifier: z.string().trim().min(1).transform(normalizeLoginIdentifier),
  password: LoginPasswordSchema,
}).strict();

export const ManagementLoginRequestSchema = z.object({
  email: z.string().trim().email().transform(normalizeLoginIdentifier),
  password: LoginPasswordSchema,
}).strict();

export const AuthenticatedHeadersSchema = z.object({
  authorization: z.string().regex(/^Bearer\s+\S+$/i),
}).passthrough();

export const CookieAuthHeadersSchema = z.object({
  'x-csrf-token': z.string().min(1),
}).passthrough();

export const RefreshRequestHeadersSchema = CookieAuthHeadersSchema;
export const LogoutRequestHeadersSchema = CookieAuthHeadersSchema;
export const CurrentUserRequestHeadersSchema = AuthenticatedHeadersSchema;
export const PasswordChangeRequestHeadersSchema = AuthenticatedHeadersSchema;
export const NoBodyRequestSchema = z.undefined();

export const AuthUserResponseSchema = z.object({
  id: z.string().uuid(),
  displayName: z.string().min(1),
  role: UserRoleSchema,
}).strict();

export const AuthSessionResponseSchema = z.object({
  id: z.string().uuid(),
  clientType: AuthClientTypeSchema,
  idleExpiresAt: z.iso.datetime({ offset: true }),
  absoluteExpiresAt: z.iso.datetime({ offset: true }),
}).strict().refine(
  (session) => Date.parse(session.idleExpiresAt) <= Date.parse(session.absoluteExpiresAt),
  'Idle expiry must not exceed absolute expiry.',
);

export const AuthTokensResponseSchema = z.object({
  accessToken: z.string().min(1),
  tokenType: z.literal('Bearer'),
  expiresIn: z.literal(600),
  user: AuthUserResponseSchema,
  session: AuthSessionResponseSchema,
}).strict();

export const WorkerLoginResponseSchema = AuthTokensResponseSchema.refine(
  (response) => response.user.role === 'WORKER' && response.session.clientType === 'WORKER',
  'Worker login must return a Worker identity and session.',
);

export const ManagementLoginResponseSchema = AuthTokensResponseSchema.refine(
  (response) => response.user.role !== 'WORKER' && response.session.clientType === 'MANAGEMENT',
  'Management login must return a management identity and session.',
);

export const RefreshResponseSchema = AuthTokensResponseSchema;

export const CurrentUserSessionResponseSchema = z.object({
  user: AuthUserResponseSchema,
  session: AuthSessionResponseSchema,
}).strict();

export const LogoutResponseSchema = z.object({
  success: z.literal(true),
}).strict();

export const PasswordChangeRequestSchema = z.object({
  currentPassword: LoginPasswordSchema,
  newPassword: NewPasswordSchema,
}).strict();

export const PasswordChangeResponseSchema = z.object({
  success: z.literal(true),
}).strict();

export const PasswordResetRequestSchema = z.object({
  email: z.string().trim().email().transform((email) => email.toLowerCase()),
}).strict();

export const PasswordResetRequestResponseSchema = z.object({
  accepted: z.literal(true),
}).strict();

export const PasswordResetCompletionRequestSchema = z.object({
  token: z.string().min(1),
  newPassword: NewPasswordSchema,
}).strict();

export const PasswordResetCompletionResponseSchema = z.object({
  success: z.literal(true),
}).strict();

export const ClientTypeHeaderSchema = AuthClientTypeSchema;

export const CsrfTokenResponseSchema = z.object({
  csrfToken: z.string().min(1),
}).strict();

export const AccountSetupCompletionRequestSchema = z.object({
  token: z.string().min(1),
  newPassword: NewPasswordSchema,
}).strict();

export const AccountSetupCompletionResponseSchema = z.object({
  success: z.literal(true),
}).strict();

export const ErrorResponseSchema = z.object({
  error: z.object({
    code: z.string().min(1),
    message: z.string().min(1),
  }).strict(),
  requestId: z.string().min(1),
}).strict();

export type WorkerLoginRequest = z.infer<typeof WorkerLoginRequestSchema>;
export type ManagementLoginRequest = z.infer<typeof ManagementLoginRequestSchema>;
export type AuthTokensResponse = z.infer<typeof AuthTokensResponseSchema>;
export type CurrentUserSessionResponse = z.infer<typeof CurrentUserSessionResponseSchema>;
export type PasswordChangeRequest = z.infer<typeof PasswordChangeRequestSchema>;
export type PasswordResetRequest = z.infer<typeof PasswordResetRequestSchema>;
export type PasswordResetCompletionRequest = z.infer<typeof PasswordResetCompletionRequestSchema>;
