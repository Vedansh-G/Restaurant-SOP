import { sql } from 'drizzle-orm';
import {
  check,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const loginIdentifierTrimCharacters = sql`' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(160) || chr(5760) || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196) || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279)`;

export const userRoleEnum = pgEnum('user_role', ['OWNER', 'ADMIN', 'SUPERVISOR', 'WORKER']);
export const userStatusEnum = pgEnum('user_status', ['ACTIVE', 'INACTIVE']);
export const loginIdentifierTypeEnum = pgEnum('login_identifier_type', ['EMAIL', 'EMPLOYEE_ID']);
export const authClientTypeEnum = pgEnum('auth_client_type', ['MANAGEMENT', 'WORKER']);
export const rateLimitBucketTypeEnum = pgEnum('rate_limit_bucket_type', ['IP', 'IDENTIFIER']);
export const outletStatusEnum = pgEnum('outlet_status', ['ACTIVE', 'INACTIVE']);
export const workShiftEnum = pgEnum('work_shift', ['MORNING', 'EVENING', 'FULL_DAY']);
export const outletAdminEndReasonEnum = pgEnum('outlet_admin_end_reason', ['REASSIGNED', 'RELEASED', 'ADMIN_DEACTIVATED']);
export const supervisorAssignmentEndReasonEnum = pgEnum('supervisor_assignment_end_reason', [
  'REMOVED',
  'SUPERVISOR_DEACTIVATED',
]);
export const workerAssignmentEndReasonEnum = pgEnum('worker_assignment_end_reason', [
  'TRANSFERRED',
  'WORKER_DEACTIVATED',
]);

export const organizations = pgTable('organizations', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name'),
  createdAt: createdAt(),
}, (table) => [
  check('organizations_name_nonempty_ck', sql`${table.name} is null or length(btrim(${table.name})) > 0`),
]);

export const users = pgTable('users', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id')
    .notNull()
    .references(() => organizations.id, { onDelete: 'restrict' }),
  displayName: text('display_name').notNull(),
  role: userRoleEnum('role').notNull(),
  status: userStatusEnum('status').notNull().default('ACTIVE'),
  phone: text('phone'),
  avatarUri: text('avatar_uri'),
  deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  unique('users_organization_id_id_uq').on(table.organizationId, table.id),
  unique('users_organization_id_id_role_uq').on(table.organizationId, table.id, table.role),
  index('users_organization_role_status_idx').on(table.organizationId, table.role, table.status),
  check('users_display_name_nonempty_ck', sql`length(btrim(${table.displayName})) > 0`),
  check(
    'users_deactivation_state_ck',
    sql`(${table.status} = 'ACTIVE' and ${table.deactivatedAt} is null) or (${table.status} = 'INACTIVE' and ${table.deactivatedAt} is not null)`,
  ),
]);

export const outlets = pgTable('outlets', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  name: text('name').notNull(),
  area: text('area').notNull(),
  city: text('city').notNull(),
  address: text('address').notNull(),
  latitude: doublePrecision('latitude').notNull(),
  longitude: doublePrecision('longitude').notNull(),
  timezone: text('timezone').notNull(),
  geofenceRadiusM: integer('geofence_radius_m').notNull().default(100),
  status: outletStatusEnum('status').notNull().default('ACTIVE'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  foreignKey({
    name: 'outlets_organization_fk',
    columns: [table.organizationId],
    foreignColumns: [organizations.id],
  }).onDelete('restrict'),
  unique('outlets_organization_id_id_uq').on(table.organizationId, table.id),
  index('outlets_organization_status_idx').on(table.organizationId, table.status),
  check('outlets_name_nonempty_ck', sql`length(btrim(${table.name})) > 0`),
  check('outlets_area_nonempty_ck', sql`length(btrim(${table.area})) > 0`),
  check('outlets_city_nonempty_ck', sql`length(btrim(${table.city})) > 0`),
  check('outlets_address_nonempty_ck', sql`length(btrim(${table.address})) > 0`),
  check('outlets_latitude_ck', sql`${table.latitude} between -90 and 90`),
  check('outlets_longitude_ck', sql`${table.longitude} between -180 and 180`),
  check('outlets_timezone_nonempty_ck', sql`length(btrim(${table.timezone})) > 0`),
  check('outlets_geofence_radius_ck', sql`${table.geofenceRadiusM} between 1 and 10000`),
]);

function roleProfileConstraints(
  tableName: string,
  role: 'ADMIN' | 'SUPERVISOR' | 'WORKER',
  organizationId: AnyPgColumn,
  userId: AnyPgColumn,
  profileRole: AnyPgColumn,
) {
  return [
    foreignKey({
      name: `${tableName}_organization_user_role_fk`,
      columns: [organizationId, userId, profileRole],
      foreignColumns: [users.organizationId, users.id, users.role],
    }).onDelete('restrict'),
    check(`${tableName}_role_ck`, sql`${profileRole} = '${sql.raw(role)}'`),
  ];
}

export const adminProfiles = pgTable('admin_profiles', {
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  profileRole: userRoleEnum('profile_role').notNull().default('ADMIN'),
  createdAt: createdAt(),
}, (table) => [
  ...roleProfileConstraints('admin_profiles', 'ADMIN', table.organizationId, table.userId, table.profileRole),
  unique('admin_profiles_organization_user_uq').on(table.organizationId, table.userId),
]);

export const supervisorProfiles = pgTable('supervisor_profiles', {
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  profileRole: userRoleEnum('profile_role').notNull().default('SUPERVISOR'),
  createdAt: createdAt(),
}, (table) => [
  ...roleProfileConstraints('supervisor_profiles', 'SUPERVISOR', table.organizationId, table.userId, table.profileRole),
  unique('supervisor_profiles_organization_user_uq').on(table.organizationId, table.userId),
]);

export const workerProfiles = pgTable('worker_profiles', {
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  profileRole: userRoleEnum('profile_role').notNull().default('WORKER'),
  jobTitle: text('job_title').notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  ...roleProfileConstraints('worker_profiles', 'WORKER', table.organizationId, table.userId, table.profileRole),
  unique('worker_profiles_organization_user_uq').on(table.organizationId, table.userId),
  check('worker_profiles_job_title_nonempty_ck', sql`length(btrim(${table.jobTitle})) > 0`),
]);

export const outletAdminAssignments = pgTable('outlet_admin_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  outletId: uuid('outlet_id').notNull(),
  adminUserId: uuid('admin_user_id').notNull(),
  assignedByUserId: uuid('assigned_by_user_id').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  endReason: outletAdminEndReasonEnum('end_reason'),
}, (table) => [
  foreignKey({
    name: 'outlet_admin_assignments_organization_outlet_fk',
    columns: [table.organizationId, table.outletId],
    foreignColumns: [outlets.organizationId, outlets.id],
  }).onDelete('restrict'),
  foreignKey({
    name: 'outlet_admin_assignments_organization_admin_fk',
    columns: [table.organizationId, table.adminUserId],
    foreignColumns: [adminProfiles.organizationId, adminProfiles.userId],
  }).onDelete('restrict'),
  foreignKey({
    name: 'outlet_admin_assignments_organization_assigner_fk',
    columns: [table.organizationId, table.assignedByUserId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  unique('outlet_admin_assignments_organization_id_uq').on(table.organizationId, table.id),
  uniqueIndex('outlet_admin_assignments_one_active_per_outlet_uq')
    .on(table.organizationId, table.outletId)
    .where(sql`${table.endedAt} is null`),
  index('outlet_admin_assignments_admin_history_idx').on(table.organizationId, table.adminUserId, table.startedAt),
  check(
    'outlet_admin_assignments_period_ck',
    sql`(${table.endedAt} is null and ${table.endReason} is null) or (${table.endedAt} > ${table.startedAt} and ${table.endReason} is not null)`,
  ),
]);

export const supervisorOutletAssignments = pgTable('supervisor_outlet_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  outletId: uuid('outlet_id').notNull(),
  supervisorUserId: uuid('supervisor_user_id').notNull(),
  assignedByUserId: uuid('assigned_by_user_id').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  endReason: supervisorAssignmentEndReasonEnum('end_reason'),
}, (table) => [
  foreignKey({
    name: 'supervisor_outlet_assignments_organization_outlet_fk',
    columns: [table.organizationId, table.outletId],
    foreignColumns: [outlets.organizationId, outlets.id],
  }).onDelete('restrict'),
  foreignKey({
    name: 'supervisor_outlet_assignments_organization_supervisor_fk',
    columns: [table.organizationId, table.supervisorUserId],
    foreignColumns: [supervisorProfiles.organizationId, supervisorProfiles.userId],
  }).onDelete('restrict'),
  foreignKey({
    name: 'supervisor_outlet_assignments_organization_assigner_fk',
    columns: [table.organizationId, table.assignedByUserId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  unique('supervisor_outlet_assignments_organization_id_uq').on(table.organizationId, table.id),
  uniqueIndex('supervisor_outlet_assignments_one_active_uq')
    .on(table.organizationId, table.outletId, table.supervisorUserId)
    .where(sql`${table.endedAt} is null`),
  index('supervisor_outlet_assignments_supervisor_history_idx').on(table.organizationId, table.supervisorUserId, table.startedAt),
  check(
    'supervisor_outlet_assignments_period_ck',
    sql`(${table.endedAt} is null and ${table.endReason} is null) or (${table.endedAt} > ${table.startedAt} and ${table.endReason} is not null)`,
  ),
]);

export const workerOutletAssignments = pgTable('worker_outlet_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  outletId: uuid('outlet_id').notNull(),
  workerUserId: uuid('worker_user_id').notNull(),
  assignedByUserId: uuid('assigned_by_user_id').notNull(),
  shift: workShiftEnum('shift').notNull(),
  startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
  endedAt: timestamp('ended_at', { withTimezone: true }),
  endReason: workerAssignmentEndReasonEnum('end_reason'),
}, (table) => [
  foreignKey({
    name: 'worker_outlet_assignments_organization_outlet_fk',
    columns: [table.organizationId, table.outletId],
    foreignColumns: [outlets.organizationId, outlets.id],
  }).onDelete('restrict'),
  foreignKey({
    name: 'worker_outlet_assignments_organization_worker_fk',
    columns: [table.organizationId, table.workerUserId],
    foreignColumns: [workerProfiles.organizationId, workerProfiles.userId],
  }).onDelete('restrict'),
  foreignKey({
    name: 'worker_outlet_assignments_organization_assigner_fk',
    columns: [table.organizationId, table.assignedByUserId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  unique('worker_outlet_assignments_organization_id_uq').on(table.organizationId, table.id),
  uniqueIndex('worker_outlet_assignments_one_active_per_worker_uq')
    .on(table.organizationId, table.workerUserId)
    .where(sql`${table.endedAt} is null`),
  index('worker_outlet_assignments_worker_history_idx').on(table.organizationId, table.workerUserId, table.startedAt),
  index('worker_outlet_assignments_outlet_shift_idx').on(table.organizationId, table.outletId, table.shift, table.endedAt),
  check(
    'worker_outlet_assignments_period_ck',
    sql`(${table.endedAt} is null and ${table.endReason} is null) or (${table.endedAt} > ${table.startedAt} and ${table.endReason} is not null)`,
  ),
]);

export const userLoginIdentifiers = pgTable('user_login_identifiers', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  type: loginIdentifierTypeEnum('type').notNull(),
  normalizedIdentifier: text('normalized_identifier').notNull(),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (table) => [
  foreignKey({
    name: 'user_login_identifiers_organization_user_fk',
    columns: [table.organizationId, table.userId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  uniqueIndex('user_login_identifiers_normalized_uq').on(table.normalizedIdentifier),
  uniqueIndex('user_login_identifiers_user_type_uq').on(table.organizationId, table.userId, table.type),
  index('user_login_identifiers_user_idx').on(table.organizationId, table.userId),
  check(
    'user_login_identifiers_normalized_ck',
    sql`${table.normalizedIdentifier} = lower(btrim(${table.normalizedIdentifier}, ${loginIdentifierTrimCharacters})) and length(${table.normalizedIdentifier}) > 0`,
  ),
  check(
    'user_login_identifiers_verified_email_ck',
    sql`${table.type} = 'EMAIL' or ${table.verifiedAt} is null`,
  ),
]);

export const passwordCredentials = pgTable('password_credentials', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  passwordHash: text('password_hash').notNull(),
  passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }).notNull().defaultNow(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (table) => [
  foreignKey({
    name: 'password_credentials_organization_user_fk',
    columns: [table.organizationId, table.userId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  uniqueIndex('password_credentials_organization_user_uq').on(table.organizationId, table.userId),
  check('password_credentials_hash_nonempty_ck', sql`length(${table.passwordHash}) > 0`),
]);

export const authSessions = pgTable('auth_sessions', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  clientType: authClientTypeEnum('client_type').notNull(),
  refreshFamilyId: uuid('refresh_family_id').defaultRandom().notNull(),
  createdAt: createdAt(),
  lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
  idleExpiresAt: timestamp('idle_expires_at', { withTimezone: true }).notNull(),
  absoluteExpiresAt: timestamp('absolute_expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  revocationReason: text('revocation_reason'),
}, (table) => [
  foreignKey({
    name: 'auth_sessions_organization_user_fk',
    columns: [table.organizationId, table.userId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  unique('auth_sessions_organization_user_id_uq').on(table.organizationId, table.userId, table.id),
  unique('auth_sessions_id_family_uq').on(table.id, table.refreshFamilyId),
  uniqueIndex('auth_sessions_refresh_family_id_uq').on(table.refreshFamilyId),
  index('auth_sessions_user_revoked_idx').on(table.organizationId, table.userId, table.revokedAt),
  index('auth_sessions_expiry_idx').on(table.idleExpiresAt, table.absoluteExpiresAt),
  check(
    'auth_sessions_expiry_order_ck',
    sql`${table.createdAt} <= ${table.lastActivityAt} and ${table.lastActivityAt} < ${table.idleExpiresAt} and ${table.idleExpiresAt} <= ${table.absoluteExpiresAt}`,
  ),
  check(
    'auth_sessions_client_expiry_limits_ck',
    sql`(
      (${table.clientType} = 'MANAGEMENT'
        and ${table.idleExpiresAt} <= ${table.lastActivityAt} + interval '12 hours'
        and ${table.absoluteExpiresAt} <= ${table.createdAt} + interval '7 days')
      or
      (${table.clientType} = 'WORKER'
        and ${table.idleExpiresAt} <= ${table.lastActivityAt} + interval '7 days'
        and ${table.absoluteExpiresAt} <= ${table.createdAt} + interval '30 days')
    )`,
  ),
  check(
    'auth_sessions_revocation_order_ck',
    sql`${table.revokedAt} is null or ${table.revokedAt} >= ${table.createdAt}`,
  ),
]);

export const refreshTokenRecords = pgTable('refresh_token_records', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  sessionId: uuid('session_id').notNull(),
  familyId: uuid('family_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  createdAt: createdAt(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  previousTokenId: uuid('previous_token_id'),
}, (table) => [
  foreignKey({
    name: 'refresh_token_records_organization_user_fk',
    columns: [table.organizationId, table.userId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  foreignKey({
    name: 'refresh_token_records_tenant_session_fk',
    columns: [table.organizationId, table.userId, table.sessionId],
    foreignColumns: [authSessions.organizationId, authSessions.userId, authSessions.id],
  }).onDelete('restrict'),
  foreignKey({
    name: 'refresh_token_records_session_family_fk',
    columns: [table.sessionId, table.familyId],
    foreignColumns: [authSessions.id, authSessions.refreshFamilyId],
  }).onDelete('restrict'),
  foreignKey({
    name: 'refresh_token_records_previous_same_family_fk',
    columns: [table.organizationId, table.userId, table.sessionId, table.familyId, table.previousTokenId],
    foreignColumns: [
      table.organizationId,
      table.userId,
      table.sessionId,
      table.familyId,
      table.id,
    ],
  }).onDelete('restrict'),
  unique('refresh_token_records_scope_id_uq').on(
    table.organizationId,
    table.userId,
    table.sessionId,
    table.familyId,
    table.id,
  ),
  uniqueIndex('refresh_token_records_token_hash_uq').on(table.tokenHash),
  uniqueIndex('refresh_token_records_one_active_per_family_uq')
    .on(table.familyId)
    .where(sql`${table.consumedAt} is null and ${table.revokedAt} is null`),
  index('refresh_token_records_session_idx').on(table.organizationId, table.userId, table.sessionId),
  index('refresh_token_records_previous_idx').on(table.previousTokenId),
  check('refresh_token_records_hash_format_ck', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
  check('refresh_token_records_expiry_order_ck', sql`${table.createdAt} < ${table.expiresAt}`),
]);

export const passwordResetTokens = pgTable('password_reset_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  tokenHash: text('token_hash').notNull(),
  createdAt: createdAt(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (table) => [
  foreignKey({
    name: 'password_reset_tokens_organization_user_fk',
    columns: [table.organizationId, table.userId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  uniqueIndex('password_reset_tokens_token_hash_uq').on(table.tokenHash),
  index('password_reset_tokens_user_expiry_idx').on(table.organizationId, table.userId, table.expiresAt),
  check('password_reset_tokens_hash_format_ck', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
  check('password_reset_tokens_expiry_order_ck', sql`${table.createdAt} < ${table.expiresAt}`),
  check(
    'password_reset_tokens_consumption_state_ck',
    sql`${table.consumedAt} is null or ${table.revokedAt} is null`,
  ),
]);

/** Single-use links that let a newly created (or re-invited) user choose their password. */
export const accountSetupTokens = pgTable('account_setup_tokens', {
  id: uuid('id').defaultRandom().primaryKey(),
  organizationId: uuid('organization_id').notNull(),
  userId: uuid('user_id').notNull(),
  /** Null when issued by the operator CLI. */
  createdByUserId: uuid('created_by_user_id'),
  tokenHash: text('token_hash').notNull(),
  createdAt: createdAt(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
}, (table) => [
  foreignKey({
    name: 'account_setup_tokens_organization_user_fk',
    columns: [table.organizationId, table.userId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  foreignKey({
    name: 'account_setup_tokens_organization_creator_fk',
    columns: [table.organizationId, table.createdByUserId],
    foreignColumns: [users.organizationId, users.id],
  }).onDelete('restrict'),
  uniqueIndex('account_setup_tokens_token_hash_uq').on(table.tokenHash),
  uniqueIndex('account_setup_tokens_one_open_per_user_uq')
    .on(table.organizationId, table.userId)
    .where(sql`${table.consumedAt} is null and ${table.revokedAt} is null`),
  check('account_setup_tokens_hash_format_ck', sql`${table.tokenHash} ~ '^[0-9a-f]{64}$'`),
  check('account_setup_tokens_expiry_order_ck', sql`${table.createdAt} < ${table.expiresAt}`),
  check(
    'account_setup_tokens_consumption_state_ck',
    sql`${table.consumedAt} is null or ${table.revokedAt} is null`,
  ),
]);

export const authRateLimitBuckets = pgTable('auth_rate_limit_buckets', {
  id: uuid('id').defaultRandom().primaryKey(),
  type: rateLimitBucketTypeEnum('type').notNull(),
  keyDigest: text('key_digest').notNull(),
  windowStartedAt: timestamp('window_started_at', { withTimezone: true }).notNull(),
  failureCount: integer('failure_count').notNull().default(0),
  delayUntil: timestamp('delay_until', { withTimezone: true }),
  updatedAt: updatedAt(),
}, (table) => [
  uniqueIndex('auth_rate_limit_buckets_type_digest_uq').on(table.type, table.keyDigest),
  index('auth_rate_limit_buckets_updated_idx').on(table.updatedAt),
  check('auth_rate_limit_buckets_digest_format_ck', sql`${table.keyDigest} ~ '^[0-9a-f]{64}$'`),
  check('auth_rate_limit_buckets_failure_count_ck', sql`${table.failureCount} >= 0`),
  check('auth_rate_limit_buckets_window_ck', sql`${table.windowStartedAt} <= ${table.updatedAt}`),
]);

export const schema = {
  organizations,
  users,
  outlets,
  adminProfiles,
  supervisorProfiles,
  workerProfiles,
  outletAdminAssignments,
  supervisorOutletAssignments,
  workerOutletAssignments,
  userLoginIdentifiers,
  passwordCredentials,
  authSessions,
  refreshTokenRecords,
  passwordResetTokens,
  accountSetupTokens,
  authRateLimitBuckets,
};
