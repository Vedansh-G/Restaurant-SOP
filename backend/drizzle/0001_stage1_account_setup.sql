CREATE TABLE "account_setup_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"token_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"consumed_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "account_setup_tokens_hash_format_ck" CHECK ("account_setup_tokens"."token_hash" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "account_setup_tokens_expiry_order_ck" CHECK ("account_setup_tokens"."created_at" < "account_setup_tokens"."expires_at"),
	CONSTRAINT "account_setup_tokens_consumption_state_ck" CHECK ("account_setup_tokens"."consumed_at" is null or "account_setup_tokens"."revoked_at" is null)
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "account_setup_tokens" ADD CONSTRAINT "account_setup_tokens_organization_user_fk" FOREIGN KEY ("organization_id","user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "account_setup_tokens" ADD CONSTRAINT "account_setup_tokens_organization_creator_fk" FOREIGN KEY ("organization_id","created_by_user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "account_setup_tokens_token_hash_uq" ON "account_setup_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "account_setup_tokens_one_open_per_user_uq" ON "account_setup_tokens" USING btree ("organization_id","user_id") WHERE "account_setup_tokens"."consumed_at" is null and "account_setup_tokens"."revoked_at" is null;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_name_nonempty_ck" CHECK ("organizations"."name" is null or length(btrim("organizations"."name")) > 0);
--> statement-breakpoint
-- Hand-written: setup-token history is never deleted by the application. Default privileges
-- would otherwise grant DELETE on this table to restaurant_sop_app.
REVOKE ALL ON TABLE "public"."account_setup_tokens" FROM PUBLIC, "restaurant_sop_app", "restaurant_sop_runtime";
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON TABLE "public"."account_setup_tokens" TO "restaurant_sop_app";
