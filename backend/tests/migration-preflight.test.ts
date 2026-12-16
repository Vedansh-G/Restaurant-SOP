import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertMigrationRoleReady,
  type MigrationRoleStatus,
} from '../src/database/migration-preflight.ts';

const validStatus: MigrationRoleStatus = {
  connected_as_migrator: true,
  authenticated_as_migrator: true,
  migrator_is_unprivileged: true,
  migrator_has_no_inherited_roles: true,
  migrator_has_no_unapproved_members: true,
  migrator_cannot_own_database: true,
  migrator_cannot_assume_database_owner: true,
  migrator_can_connect: true,
  migrator_can_create_schemas_in_database: true,
  migrator_can_use_public_schema: true,
  migrator_can_create_public_schema: true,
  app_is_restricted: true,
  app_has_no_memberships: true,
  app_cannot_own_database: true,
  app_cannot_assume_database_owner: true,
  app_can_use_public_schema: true,
  runtime_is_restricted: true,
  runtime_inherits_privileges: true,
  runtime_inherits_app: true,
  runtime_has_no_unapproved_memberships: true,
  runtime_cannot_assume_migrator: true,
  runtime_cannot_own_database: true,
  runtime_cannot_assume_database_owner: true,
  runtime_can_connect: true,
  runtime_cannot_create_schemas_in_database: true,
  runtime_cannot_create_public_schema: true,
  runtime_can_use_public_schema: true,
};

test('migration role preflight accepts the restricted, separated database roles', () => {
  assert.doesNotThrow(() => assertMigrationRoleReady(validStatus));
});

test('migration role preflight rejects identity, membership, ownership and schema-privilege failures', () => {
  const invalidChecks: Partial<MigrationRoleStatus>[] = [
    { connected_as_migrator: false },
    { authenticated_as_migrator: false },
    { migrator_has_no_inherited_roles: false },
    { migrator_has_no_unapproved_members: false },
    { migrator_cannot_own_database: false },
    { migrator_cannot_assume_database_owner: false },
    { migrator_can_use_public_schema: false },
    { migrator_can_create_public_schema: false },
    { runtime_cannot_create_public_schema: false },
  ];

  for (const invalidCheck of invalidChecks) {
    assert.throws(
      () => assertMigrationRoleReady({ ...validStatus, ...invalidCheck }),
      /Migration database role preflight failed:/,
    );
  }
});
