CREATE TYPE "public"."outlet_admin_end_reason" AS ENUM('REASSIGNED', 'RELEASED', 'ADMIN_DEACTIVATED');--> statement-breakpoint
CREATE TYPE "public"."outlet_status" AS ENUM('ACTIVE', 'INACTIVE');--> statement-breakpoint
CREATE TYPE "public"."supervisor_assignment_end_reason" AS ENUM('REMOVED', 'SUPERVISOR_DEACTIVATED');--> statement-breakpoint
CREATE TYPE "public"."work_shift" AS ENUM('MORNING', 'EVENING', 'FULL_DAY');--> statement-breakpoint
CREATE TYPE "public"."worker_assignment_end_reason" AS ENUM('TRANSFERRED', 'WORKER_DEACTIVATED');--> statement-breakpoint
CREATE TABLE "admin_profiles" (
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"profile_role" "user_role" DEFAULT 'ADMIN' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_profiles_organization_user_uq" UNIQUE("organization_id","user_id"),
	CONSTRAINT "admin_profiles_role_ck" CHECK ("admin_profiles"."profile_role" = 'ADMIN')
);
--> statement-breakpoint
CREATE TABLE "outlet_admin_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"admin_user_id" uuid NOT NULL,
	"assigned_by_user_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" "outlet_admin_end_reason",
	CONSTRAINT "outlet_admin_assignments_organization_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "outlet_admin_assignments_period_ck" CHECK (("outlet_admin_assignments"."ended_at" is null and "outlet_admin_assignments"."end_reason" is null) or ("outlet_admin_assignments"."ended_at" > "outlet_admin_assignments"."started_at" and "outlet_admin_assignments"."end_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "outlets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"area" text NOT NULL,
	"city" text NOT NULL,
	"address" text NOT NULL,
	"latitude" double precision NOT NULL,
	"longitude" double precision NOT NULL,
	"timezone" text NOT NULL,
	"geofence_radius_m" integer DEFAULT 100 NOT NULL,
	"status" "outlet_status" DEFAULT 'ACTIVE' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "outlets_organization_id_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "outlets_name_nonempty_ck" CHECK (length(btrim("outlets"."name")) > 0),
	CONSTRAINT "outlets_area_nonempty_ck" CHECK (length(btrim("outlets"."area")) > 0),
	CONSTRAINT "outlets_city_nonempty_ck" CHECK (length(btrim("outlets"."city")) > 0),
	CONSTRAINT "outlets_address_nonempty_ck" CHECK (length(btrim("outlets"."address")) > 0),
	CONSTRAINT "outlets_latitude_ck" CHECK ("outlets"."latitude" between -90 and 90),
	CONSTRAINT "outlets_longitude_ck" CHECK ("outlets"."longitude" between -180 and 180),
	CONSTRAINT "outlets_timezone_nonempty_ck" CHECK (length(btrim("outlets"."timezone")) > 0),
	CONSTRAINT "outlets_geofence_radius_ck" CHECK ("outlets"."geofence_radius_m" between 1 and 10000)
);
--> statement-breakpoint
CREATE TABLE "supervisor_outlet_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"supervisor_user_id" uuid NOT NULL,
	"assigned_by_user_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" "supervisor_assignment_end_reason",
	CONSTRAINT "supervisor_outlet_assignments_organization_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "supervisor_outlet_assignments_period_ck" CHECK (("supervisor_outlet_assignments"."ended_at" is null and "supervisor_outlet_assignments"."end_reason" is null) or ("supervisor_outlet_assignments"."ended_at" > "supervisor_outlet_assignments"."started_at" and "supervisor_outlet_assignments"."end_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "supervisor_profiles" (
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"profile_role" "user_role" DEFAULT 'SUPERVISOR' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "supervisor_profiles_organization_user_uq" UNIQUE("organization_id","user_id"),
	CONSTRAINT "supervisor_profiles_role_ck" CHECK ("supervisor_profiles"."profile_role" = 'SUPERVISOR')
);
--> statement-breakpoint
CREATE TABLE "worker_outlet_assignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"outlet_id" uuid NOT NULL,
	"worker_user_id" uuid NOT NULL,
	"assigned_by_user_id" uuid NOT NULL,
	"shift" "work_shift" NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"end_reason" "worker_assignment_end_reason",
	CONSTRAINT "worker_outlet_assignments_organization_id_uq" UNIQUE("organization_id","id"),
	CONSTRAINT "worker_outlet_assignments_period_ck" CHECK (("worker_outlet_assignments"."ended_at" is null and "worker_outlet_assignments"."end_reason" is null) or ("worker_outlet_assignments"."ended_at" > "worker_outlet_assignments"."started_at" and "worker_outlet_assignments"."end_reason" is not null))
);
--> statement-breakpoint
CREATE TABLE "worker_profiles" (
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"profile_role" "user_role" DEFAULT 'WORKER' NOT NULL,
	"job_title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "worker_profiles_organization_user_uq" UNIQUE("organization_id","user_id"),
	CONSTRAINT "worker_profiles_role_ck" CHECK ("worker_profiles"."profile_role" = 'WORKER'),
	CONSTRAINT "worker_profiles_job_title_nonempty_ck" CHECK (length(btrim("worker_profiles"."job_title")) > 0)
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "avatar_uri" text;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "deactivated_at" timestamp with time zone;--> statement-breakpoint
UPDATE "users" SET "deactivated_at" = "updated_at" WHERE "status" = 'INACTIVE' AND "deactivated_at" IS NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_organization_id_id_role_uq" UNIQUE("organization_id","id","role");--> statement-breakpoint
ALTER TABLE "admin_profiles" ADD CONSTRAINT "admin_profiles_organization_user_role_fk" FOREIGN KEY ("organization_id","user_id","profile_role") REFERENCES "public"."users"("organization_id","id","role") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_admin_assignments" ADD CONSTRAINT "outlet_admin_assignments_organization_outlet_fk" FOREIGN KEY ("organization_id","outlet_id") REFERENCES "public"."outlets"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_admin_assignments" ADD CONSTRAINT "outlet_admin_assignments_organization_admin_fk" FOREIGN KEY ("organization_id","admin_user_id") REFERENCES "public"."admin_profiles"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlet_admin_assignments" ADD CONSTRAINT "outlet_admin_assignments_organization_assigner_fk" FOREIGN KEY ("organization_id","assigned_by_user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outlets" ADD CONSTRAINT "outlets_organization_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supervisor_outlet_assignments" ADD CONSTRAINT "supervisor_outlet_assignments_organization_outlet_fk" FOREIGN KEY ("organization_id","outlet_id") REFERENCES "public"."outlets"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supervisor_outlet_assignments" ADD CONSTRAINT "supervisor_outlet_assignments_organization_supervisor_fk" FOREIGN KEY ("organization_id","supervisor_user_id") REFERENCES "public"."supervisor_profiles"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supervisor_outlet_assignments" ADD CONSTRAINT "supervisor_outlet_assignments_organization_assigner_fk" FOREIGN KEY ("organization_id","assigned_by_user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "supervisor_profiles" ADD CONSTRAINT "supervisor_profiles_organization_user_role_fk" FOREIGN KEY ("organization_id","user_id","profile_role") REFERENCES "public"."users"("organization_id","id","role") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_outlet_assignments" ADD CONSTRAINT "worker_outlet_assignments_organization_outlet_fk" FOREIGN KEY ("organization_id","outlet_id") REFERENCES "public"."outlets"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_outlet_assignments" ADD CONSTRAINT "worker_outlet_assignments_organization_worker_fk" FOREIGN KEY ("organization_id","worker_user_id") REFERENCES "public"."worker_profiles"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_outlet_assignments" ADD CONSTRAINT "worker_outlet_assignments_organization_assigner_fk" FOREIGN KEY ("organization_id","assigned_by_user_id") REFERENCES "public"."users"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "worker_profiles" ADD CONSTRAINT "worker_profiles_organization_user_role_fk" FOREIGN KEY ("organization_id","user_id","profile_role") REFERENCES "public"."users"("organization_id","id","role") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outlet_admin_assignments_one_active_per_outlet_uq" ON "outlet_admin_assignments" USING btree ("organization_id","outlet_id") WHERE "outlet_admin_assignments"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "outlet_admin_assignments_admin_history_idx" ON "outlet_admin_assignments" USING btree ("organization_id","admin_user_id","started_at");--> statement-breakpoint
CREATE INDEX "outlets_organization_status_idx" ON "outlets" USING btree ("organization_id","status");--> statement-breakpoint
CREATE UNIQUE INDEX "supervisor_outlet_assignments_one_active_uq" ON "supervisor_outlet_assignments" USING btree ("organization_id","outlet_id","supervisor_user_id") WHERE "supervisor_outlet_assignments"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "supervisor_outlet_assignments_supervisor_history_idx" ON "supervisor_outlet_assignments" USING btree ("organization_id","supervisor_user_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "worker_outlet_assignments_one_active_per_worker_uq" ON "worker_outlet_assignments" USING btree ("organization_id","worker_user_id") WHERE "worker_outlet_assignments"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "worker_outlet_assignments_worker_history_idx" ON "worker_outlet_assignments" USING btree ("organization_id","worker_user_id","started_at");--> statement-breakpoint
CREATE INDEX "worker_outlet_assignments_outlet_shift_idx" ON "worker_outlet_assignments" USING btree ("organization_id","outlet_id","shift","ended_at");--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_deactivation_state_ck" CHECK (("users"."status" = 'ACTIVE' and "users"."deactivated_at" is null) or ("users"."status" = 'INACTIVE' and "users"."deactivated_at" is not null));--> statement-breakpoint
REVOKE DELETE ON TABLE "public"."users", "public"."outlets", "public"."admin_profiles", "public"."supervisor_profiles", "public"."worker_profiles", "public"."outlet_admin_assignments", "public"."supervisor_outlet_assignments", "public"."worker_outlet_assignments" FROM PUBLIC, "restaurant_sop_app", "restaurant_sop_runtime";