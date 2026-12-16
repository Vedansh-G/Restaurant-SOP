-- Create the dedicated database first, then run this as a PostgreSQL superuser connected to it.
-- Roles are cluster-wide; database grants/defaults below apply to the current database.
-- Set login passwords through the deployment secret manager; do not put them here.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'restaurant_sop_app') THEN
    EXECUTE 'CREATE ROLE restaurant_sop_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'restaurant_sop_runtime') THEN
    EXECUTE 'CREATE ROLE restaurant_sop_runtime LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'restaurant_sop_migrator') THEN
    EXECUTE 'CREATE ROLE restaurant_sop_migrator LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS';
  END IF;
END;
$$;

ALTER ROLE restaurant_sop_app
  NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE restaurant_sop_runtime
  LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
ALTER ROLE restaurant_sop_migrator
  LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;

GRANT restaurant_sop_app TO restaurant_sop_runtime;
REVOKE restaurant_sop_migrator FROM restaurant_sop_app, restaurant_sop_runtime;

DO $$
DECLARE
  app_role_oid oid;
  runtime_role_oid oid;
  migrator_role_oid oid;
BEGIN
  SELECT oid INTO app_role_oid FROM pg_roles WHERE rolname = 'restaurant_sop_app';
  SELECT oid INTO runtime_role_oid FROM pg_roles WHERE rolname = 'restaurant_sop_runtime';
  SELECT oid INTO migrator_role_oid FROM pg_roles WHERE rolname = 'restaurant_sop_migrator';

  IF EXISTS (SELECT 1 FROM pg_auth_members WHERE member = app_role_oid)
    OR EXISTS (
      SELECT 1
      FROM pg_auth_members
      WHERE member = runtime_role_oid
        AND roleid <> app_role_oid
    ) THEN
    RAISE EXCEPTION 'Application roles may inherit only the approved restaurant_sop_app runtime grants';
  END IF;

    IF EXISTS (
      SELECT 1
      FROM pg_auth_members
      WHERE member = migrator_role_oid
         OR roleid = migrator_role_oid
    ) THEN
      RAISE EXCEPTION 'The migration role must not inherit from or grant membership to other roles';
    END IF;
END;
$$;

REVOKE CREATE ON SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM restaurant_sop_app, restaurant_sop_runtime;
GRANT USAGE ON SCHEMA public TO restaurant_sop_app;
GRANT USAGE ON SCHEMA public TO restaurant_sop_migrator;
GRANT CREATE ON SCHEMA public TO restaurant_sop_migrator;

DO $$
BEGIN
  EXECUTE format('REVOKE CREATE ON DATABASE %I FROM PUBLIC', current_database());
  EXECUTE format(
    'REVOKE CREATE ON DATABASE %I FROM restaurant_sop_app, restaurant_sop_runtime',
    current_database()
  );
  EXECUTE format(
    'GRANT CONNECT, CREATE ON DATABASE %I TO restaurant_sop_migrator',
    current_database()
  );
  EXECUTE format(
    'GRANT CONNECT ON DATABASE %I TO restaurant_sop_app',
    current_database()
  );
  EXECUTE format(
    'GRANT CONNECT ON DATABASE %I TO restaurant_sop_runtime',
    current_database()
  );
END;
$$;

DO $$
DECLARE
  database_owner_oid oid;
  app_role_oid oid;
  runtime_role_oid oid;
  migrator_role_oid oid;
BEGIN
  SELECT datdba INTO database_owner_oid
  FROM pg_database
  WHERE datname = current_database();
  SELECT oid INTO app_role_oid FROM pg_roles WHERE rolname = 'restaurant_sop_app';
  SELECT oid INTO runtime_role_oid FROM pg_roles WHERE rolname = 'restaurant_sop_runtime';
  SELECT oid INTO migrator_role_oid FROM pg_roles WHERE rolname = 'restaurant_sop_migrator';

  IF database_owner_oid = app_role_oid
    OR database_owner_oid = runtime_role_oid
    OR pg_has_role(app_role_oid, database_owner_oid, 'MEMBER')
    OR pg_has_role(runtime_role_oid, database_owner_oid, 'MEMBER') THEN
    RAISE EXCEPTION 'Runtime/application roles must not own or inherit ownership of the database';
  END IF;

  IF database_owner_oid = migrator_role_oid
    OR pg_has_role(migrator_role_oid, database_owner_oid, 'MEMBER') THEN
    RAISE EXCEPTION 'The migration role must not own or inherit ownership of the database';
  END IF;
END;
$$;

ALTER DEFAULT PRIVILEGES FOR ROLE restaurant_sop_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO restaurant_sop_app;
ALTER DEFAULT PRIVILEGES FOR ROLE restaurant_sop_migrator IN SCHEMA public
  GRANT USAGE ON TYPES TO restaurant_sop_app;
