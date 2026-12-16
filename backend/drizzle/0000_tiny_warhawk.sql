CREATE TYPE "public"."auth_client_type" AS ENUM('MANAGEMENT', 'WORKER');--> statement-breakpoint
CREATE TYPE "public"."login_identifier_type" AS ENUM('EMAIL', 'EMPLOYEE_ID');--> statement-breakpoint
CREATE TYPE "public"."rate_limit_bucket_type" AS ENUM('IP', 'IDENTIFIER');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('OWNER', 'ADMIN', 'SUPERVISOR', 'WORKER');--> statement-breakpoint
CREATE TYPE "public"."user_status" AS ENUM('ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TABLE "auth_rate_limit_buckets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "rate_limit_bucket_type" NOT NULL,
	"key_digest" text NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"failure_count" integer DEFAULT 0 NOT NULL,
	"delay_until" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_rate_limit_buckets_digest_format_ck" CHECK ("auth_rate_limit_buckets"."key_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "auth_rate_limit_buckets_failure_count_ck" CHECK ("auth_rate_limit_buckets"."failure_count" >= 0),
	CONSTRAINT "auth_rate_limit_buckets_window_ck" CHECK ("auth_rate_limit_buckets"."window_started_at" <= "auth_rate_limit_buckets"."updated_at")
);
--> statement-breakpoint
CREATE TABLE "auth_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"client_type" "auth_client_type" NOT NULL,
	"refresh_family_id" uuid DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_activity_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idle_expires_at" timestamp with time zone NOT NULL,
	"absolute_expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"revocation_reason" text,
	CONSTRAINT "auth_sessions_organization_user_id_uq" UNIQUE("organization_id","user_id","id"),
	CONSTRAINT "auth_sessions_id_family_uq" UNIQUE("id","refresh_family_id"),
	CONSTRAINT "auth_sessions_expiry_order_ck" CHECK ("auth_sessions"."created_at" <= "auth_sessions"."last_activity_at" and "auth_sessions"."last_activity_at" < "auth_sessions"."idle_expires_at" and "auth_sessions"."idle_expires_at" <= "auth_sessions"."absolute_expires_at"),
	CONSTRAINT "auth_sessions_client_expiry_limits_ck" CHECK ((
      ("auth_sessions"."client_type" = 'MANAGEMENT'
        and "auth_sessions"."idle_expires_at" <= "auth_sessions"."last_activity_at" + interval '12 hours'
        and "auth_sessions"."absolute_expires_at" <= "auth_sessions"."created_at" + interval '7 days')
      or
      ("auth_sessions"."client_type" = 'WORKER'
        and "auth_sessions"."idle_expires_at" <= "auth_sessions"."last_activity_at" + interval '7 days'
        and "auth_sessions"."absolute_expires_at" <= "auth_sessions"."created_at" + interval '30 days')
    )),
	CONSTRAINT "auth_sessions_revocation_order_ck" CHECK ("auth_sessions"."revoked_at" is null or "auth_sessions"."revoked_at" >= "auth_sessions"."created_at")
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "password_credentials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"password_hash" text NOT NULL,
	"password_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "password_credentials_hash_nonempty_ck" CHECK (length("password_credentials"."password_hash") > 0)
);
--> statement-breakpoint
CREATE TABLE "password_reset_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "password_reset_tokens_hash_format_ck" CHECK ("password_reset_tokens"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "password_reset_tokens_expiry_order_ck" CHECK ("password_reset_tokens"."created_at" < "password_reset_tokens"."expires_at"),
	CONSTRAINT "password_reset_tokens_consumption_state_ck" CHECK ("password_reset_tokens"."consumed_at" is null or "password_reset_tokens"."revoked_at" is null)
);
--> statement-breakpoint
CREATE TABLE "refresh_token_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"session_id" uuid NOT NULL,
	"family_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"previous_token_id" uuid,
	CONSTRAINT "refresh_token_records_scope_id_uq" UNIQUE("organization_id","user_id","session_id","family_id","id"),
	CONSTRAINT "refresh_token_records_hash_format_ck" CHECK ("refresh_token_records"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "refresh_token_records_expiry_order_ck" CHECK ("refresh_token_records"."created_at" < "refresh_token_records"."expires_at")
);
--> statement-breakpoint
CREATE TABLE "user_login_identifiers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"type" "login_identifier_type" NOT NULL,
	"normalized_identifier" text NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_login_identifiers_normalized_ck" CHECK ("user_login_identifiers"."normalized_identifier" = lower(btrim("user_login_identifiers"."normalized_identifier", ' ' || chr(9) || chr(10) || chr(11) || chr(12) || chr(13) || chr(160) || chr(5760) || chr(8192) || chr(8193) || chr(8194) || chr(8195) || chr(8196) || chr(8197) || chr(8198) || chr(8199) || chr(8200) || chr(8201) || chr(8202) || chr(8232) || chr(8233) || chr(8239) || chr(8287) || chr(12288) || chr(65279))) and length("user_login_identifiers"."normalized_identifier") > 0),
	CONSTRAINT "user_login_identifiers_verified_email_ck" CHECK ("user_login_identifiers"."type" = 'EMAIL' or "user_login_identifiers"."verified_at" is null)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"display_name" text NOT NULL,
	"role" "user_role" NOT NULL,
	"status" "user_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_organization_id_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "users_display_name_nonempty_ck" CHECK (length(btrim("users"."display_name")) > 0)
);
--> statement-breakpoint
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_organization_user_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_credentials" ADD CONSTRAINT "password_credentials_organization_user_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "password_reset_tokens" ADD CONSTRAINT "password_reset_tokens_organization_user_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_token_records" ADD CONSTRAINT "refresh_token_records_organization_user_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_token_records" ADD CONSTRAINT "refresh_token_records_tenant_session_fk" FOREIGN KEY ("organization_id","user_id","session_id") REFERENCES "public"."auth_sessions"("organization_id","user_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_token_records" ADD CONSTRAINT "refresh_token_records_session_family_fk" FOREIGN KEY ("session_id","family_id") REFERENCES "public"."auth_sessions"("id","refresh_family_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refresh_token_records" ADD CONSTRAINT "refresh_token_records_previous_same_family_fk" FOREIGN KEY ("organization_id","user_id","session_id","family_id","previous_token_id") REFERENCES "public"."refresh_token_records"("organization_id","user_id","session_id","family_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_login_identifiers" ADD CONSTRAINT "user_login_identifiers_organization_user_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "auth_rate_limit_buckets_type_digest_uq" ON "auth_rate_limit_buckets" USING btree ("type","key_digest");--> statement-breakpoint
CREATE INDEX "auth_rate_limit_buckets_updated_idx" ON "auth_rate_limit_buckets" USING btree ("updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "auth_sessions_refresh_family_id_uq" ON "auth_sessions" USING btree ("refresh_family_id");--> statement-breakpoint
CREATE INDEX "auth_sessions_user_revoked_idx" ON "auth_sessions" USING btree ("organization_id","user_id","revoked_at");--> statement-breakpoint
CREATE INDEX "auth_sessions_expiry_idx" ON "auth_sessions" USING btree ("idle_expires_at","absolute_expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "password_credentials_organization_user_uq" ON "password_credentials" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "password_reset_tokens_token_hash_uq" ON "password_reset_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "password_reset_tokens_user_expiry_idx" ON "password_reset_tokens" USING btree ("organization_id","user_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "refresh_token_records_token_hash_uq" ON "refresh_token_records" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "refresh_token_records_one_active_per_family_uq" ON "refresh_token_records" USING btree ("family_id") WHERE "refresh_token_records"."consumed_at" is null and "refresh_token_records"."revoked_at" is null;--> statement-breakpoint
CREATE INDEX "refresh_token_records_session_idx" ON "refresh_token_records" USING btree ("organization_id","user_id","session_id");--> statement-breakpoint
CREATE INDEX "refresh_token_records_previous_idx" ON "refresh_token_records" USING btree ("previous_token_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_login_identifiers_normalized_uq" ON "user_login_identifiers" USING btree ("normalized_identifier");--> statement-breakpoint
CREATE UNIQUE INDEX "user_login_identifiers_user_type_uq" ON "user_login_identifiers" USING btree ("organization_id","user_id","type");--> statement-breakpoint
CREATE INDEX "user_login_identifiers_user_idx" ON "user_login_identifiers" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "users_organization_role_status_idx" ON "users" USING btree ("organization_id","role","status");
--> statement-breakpoint
CREATE FUNCTION "public"."protect_refresh_token_record_update"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	IF ROW(
		NEW.id,
		NEW.organization_id,
		NEW.user_id,
		NEW.session_id,
		NEW.family_id,
		NEW.token_hash,
		NEW.created_at,
		NEW.expires_at,
		NEW.previous_token_id
	) IS DISTINCT FROM ROW(
		OLD.id,
		OLD.organization_id,
		OLD.user_id,
		OLD.session_id,
		OLD.family_id,
		OLD.token_hash,
		OLD.created_at,
		OLD.expires_at,
		OLD.previous_token_id
	) THEN
		RAISE EXCEPTION 'Refresh-token identity and lineage are immutable'
			USING ERRCODE = '23514';
	END IF;

	IF (OLD.consumed_at IS NOT NULL AND NEW.consumed_at IS DISTINCT FROM OLD.consumed_at)
		OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN
		RAISE EXCEPTION 'Refresh-token consumed and revoked states are irreversible'
			USING ERRCODE = '23514';
	END IF;

	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."protect_refresh_token_record_delete"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
	session_absolute_expires_at timestamp with time zone;
BEGIN
	SELECT absolute_expires_at
	INTO session_absolute_expires_at
	FROM "public"."auth_sessions"
	WHERE id = OLD.session_id
	FOR SHARE;

	IF session_absolute_expires_at IS NULL
		OR statement_timestamp() < session_absolute_expires_at THEN
		RAISE EXCEPTION 'Refresh-token history cannot be deleted before session absolute expiry'
			USING ERRCODE = '23514';
	END IF;

	RETURN OLD;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."protect_refresh_token_record_truncate"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	IF EXISTS (
		SELECT 1
		FROM "public"."refresh_token_records" AS token_record
		LEFT JOIN "public"."auth_sessions" AS auth_session
			ON auth_session.id = token_record.session_id
		WHERE auth_session.id IS NULL
			OR auth_session.absolute_expires_at > statement_timestamp()
	) THEN
		RAISE EXCEPTION 'Refresh-token history cannot be truncated before session absolute expiry'
			USING ERRCODE = '23514';
	END IF;

	RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE FUNCTION "public"."protect_auth_session_absolute_expiry"()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
	IF NEW.absolute_expires_at IS DISTINCT FROM OLD.absolute_expires_at THEN
		RAISE EXCEPTION 'Session absolute expiry is immutable'
			USING ERRCODE = '23514';
	END IF;

	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "refresh_token_record_update_guard"
BEFORE UPDATE ON "public"."refresh_token_records"
FOR EACH ROW
EXECUTE FUNCTION "public"."protect_refresh_token_record_update"();
--> statement-breakpoint
CREATE TRIGGER "refresh_token_record_delete_guard"
BEFORE DELETE ON "public"."refresh_token_records"
FOR EACH ROW
EXECUTE FUNCTION "public"."protect_refresh_token_record_delete"();
--> statement-breakpoint
CREATE TRIGGER "refresh_token_record_truncate_guard"
BEFORE TRUNCATE ON "public"."refresh_token_records"
FOR EACH STATEMENT
EXECUTE FUNCTION "public"."protect_refresh_token_record_truncate"();
--> statement-breakpoint
CREATE TRIGGER "auth_session_absolute_expiry_guard"
BEFORE UPDATE OF "absolute_expires_at" ON "public"."auth_sessions"
FOR EACH ROW
EXECUTE FUNCTION "public"."protect_auth_session_absolute_expiry"();
--> statement-breakpoint
ALTER TABLE "public"."refresh_token_records" ENABLE ALWAYS TRIGGER "refresh_token_record_update_guard";
--> statement-breakpoint
ALTER TABLE "public"."refresh_token_records" ENABLE ALWAYS TRIGGER "refresh_token_record_delete_guard";
--> statement-breakpoint
ALTER TABLE "public"."refresh_token_records" ENABLE ALWAYS TRIGGER "refresh_token_record_truncate_guard";
--> statement-breakpoint
ALTER TABLE "public"."auth_sessions" ENABLE ALWAYS TRIGGER "auth_session_absolute_expiry_guard";
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE
	"public"."organizations",
	"public"."users",
	"public"."user_login_identifiers",
	"public"."password_credentials",
	"public"."auth_sessions",
	"public"."refresh_token_records",
	"public"."password_reset_tokens",
	"public"."auth_rate_limit_buckets"
TO "restaurant_sop_app";
--> statement-breakpoint
GRANT USAGE ON TYPE
	"public"."auth_client_type",
	"public"."login_identifier_type",
	"public"."rate_limit_bucket_type",
	"public"."user_role",
	"public"."user_status"
TO "restaurant_sop_app";
--> statement-breakpoint
REVOKE TRUNCATE, REFERENCES, TRIGGER ON TABLE
	"public"."refresh_token_records",
	"public"."auth_sessions"
FROM PUBLIC, "restaurant_sop_app", "restaurant_sop_runtime";
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."protect_refresh_token_record_update"() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."protect_refresh_token_record_update"() TO "restaurant_sop_app";
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."protect_refresh_token_record_delete"() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."protect_refresh_token_record_delete"() TO "restaurant_sop_app";
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."protect_refresh_token_record_truncate"() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."protect_refresh_token_record_truncate"() TO "restaurant_sop_app";
--> statement-breakpoint
REVOKE ALL ON FUNCTION "public"."protect_auth_session_absolute_expiry"() FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION "public"."protect_auth_session_absolute_expiry"() TO "restaurant_sop_app";