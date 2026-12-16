import type { Client } from 'pg';

export interface MigrationRoleStatus {
  connected_as_migrator: boolean;
  authenticated_as_migrator: boolean;
  migrator_is_unprivileged: boolean;
  migrator_has_no_inherited_roles: boolean;
  migrator_has_no_unapproved_members: boolean;
  migrator_cannot_own_database: boolean;
  migrator_cannot_assume_database_owner: boolean;
  migrator_can_connect: boolean;
  migrator_can_create_schemas_in_database: boolean;
  migrator_can_use_public_schema: boolean;
  migrator_can_create_public_schema: boolean;
  app_is_restricted: boolean;
  app_has_no_memberships: boolean;
  app_cannot_own_database: boolean;
  app_cannot_assume_database_owner: boolean;
  app_can_use_public_schema: boolean;
  runtime_is_restricted: boolean;
  runtime_inherits_privileges: boolean;
  runtime_inherits_app: boolean;
  runtime_has_no_unapproved_memberships: boolean;
  runtime_cannot_assume_migrator: boolean;
  runtime_cannot_own_database: boolean;
  runtime_cannot_assume_database_owner: boolean;
  runtime_can_connect: boolean;
  runtime_cannot_create_schemas_in_database: boolean;
  runtime_cannot_create_public_schema: boolean;
  runtime_can_use_public_schema: boolean;
}

export const migrationRoleStatusQuery = `
  SELECT
    current_user = migrator.rolname AS connected_as_migrator,
    session_user = migrator.rolname AS authenticated_as_migrator,
    NOT migrator.rolsuper
      AND NOT migrator.rolcreatedb
      AND NOT migrator.rolcreaterole
      AND NOT migrator.rolreplication
      AND NOT migrator.rolbypassrls AS migrator_is_unprivileged,
    NOT EXISTS (
      SELECT 1
      FROM pg_roles AS inherited_role
      WHERE inherited_role.oid <> migrator.oid
        AND pg_has_role(migrator.oid, inherited_role.oid, 'MEMBER')
    ) AS migrator_has_no_inherited_roles,
    NOT EXISTS (
      SELECT 1
      FROM pg_roles AS member_role
      WHERE member_role.oid <> migrator.oid
        AND NOT member_role.rolsuper
        AND pg_has_role(member_role.oid, migrator.oid, 'MEMBER')
    ) AS migrator_has_no_unapproved_members,
    database_entry.datdba <> migrator.oid AS migrator_cannot_own_database,
    NOT pg_has_role(migrator.oid, database_entry.datdba, 'MEMBER') AS migrator_cannot_assume_database_owner,
    has_database_privilege(migrator.oid, current_database(), 'CONNECT') AS migrator_can_connect,
    has_database_privilege(migrator.oid, current_database(), 'CREATE') AS migrator_can_create_schemas_in_database,
    has_schema_privilege(migrator.oid, 'public', 'USAGE') AS migrator_can_use_public_schema,
    has_schema_privilege(migrator.oid, 'public', 'CREATE') AS migrator_can_create_public_schema,
    NOT app.rolcanlogin
      AND NOT app.rolsuper
      AND NOT app.rolcreatedb
      AND NOT app.rolcreaterole
      AND NOT app.rolreplication
      AND NOT app.rolbypassrls AS app_is_restricted,
    NOT EXISTS (
      SELECT 1
      FROM pg_roles AS inherited_role
      WHERE inherited_role.oid <> app.oid
        AND pg_has_role(app.oid, inherited_role.oid, 'MEMBER')
    ) AS app_has_no_memberships,
    database_entry.datdba <> app.oid AS app_cannot_own_database,
    NOT pg_has_role(app.oid, database_entry.datdba, 'MEMBER') AS app_cannot_assume_database_owner,
    has_schema_privilege(app.oid, 'public', 'USAGE') AS app_can_use_public_schema,
    runtime.rolinherit AS runtime_inherits_privileges,
    runtime.rolcanlogin
      AND runtime.rolinherit
      AND NOT runtime.rolsuper
      AND NOT runtime.rolcreatedb
      AND NOT runtime.rolcreaterole
      AND NOT runtime.rolreplication
      AND NOT runtime.rolbypassrls AS runtime_is_restricted,
    pg_has_role(runtime.oid, app.oid, 'USAGE') AS runtime_inherits_app,
    NOT EXISTS (
      SELECT 1
      FROM pg_roles AS inherited_role
      WHERE inherited_role.oid <> runtime.oid
        AND inherited_role.oid <> app.oid
        AND pg_has_role(runtime.oid, inherited_role.oid, 'MEMBER')
    ) AS runtime_has_no_unapproved_memberships,
    NOT pg_has_role(runtime.oid, migrator.oid, 'MEMBER') AS runtime_cannot_assume_migrator,
    database_entry.datdba <> runtime.oid AS runtime_cannot_own_database,
    NOT pg_has_role(runtime.oid, database_entry.datdba, 'MEMBER') AS runtime_cannot_assume_database_owner,
    has_database_privilege(runtime.oid, current_database(), 'CONNECT') AS runtime_can_connect,
    NOT has_database_privilege(runtime.oid, current_database(), 'CREATE') AS runtime_cannot_create_schemas_in_database,
    NOT has_schema_privilege(runtime.oid, 'public', 'CREATE') AS runtime_cannot_create_public_schema,
    has_schema_privilege(runtime.oid, 'public', 'USAGE') AS runtime_can_use_public_schema
  FROM pg_roles AS app
  CROSS JOIN pg_roles AS runtime
  CROSS JOIN pg_roles AS migrator
  CROSS JOIN pg_database AS database_entry
  WHERE app.rolname = 'restaurant_sop_app'
    AND runtime.rolname = 'restaurant_sop_runtime'
    AND migrator.rolname = 'restaurant_sop_migrator'
    AND database_entry.datname = current_database()
`;

export function assertMigrationRoleReady(status: MigrationRoleStatus): void {
  const failedChecks = Object.entries(status)
    .filter(([, passed]) => !passed)
    .map(([check]) => check);

  if (failedChecks.length > 0) {
    throw new Error(`Migration database role preflight failed: ${failedChecks.join(', ')}`);
  }
}

export async function verifyMigrationRole(client: Pick<Client, 'query'>): Promise<void> {
  const result = await client.query<MigrationRoleStatus>(migrationRoleStatusQuery);
  if (result.rows.length !== 1) {
    throw new Error('Migration database role preflight failed: required roles are missing.');
  }
  assertMigrationRoleReady(result.rows[0]);
}
