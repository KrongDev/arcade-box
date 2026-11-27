CREATE TABLE "app"."app_release" (
	"id" smallint PRIMARY KEY NOT NULL,
	"live_version_id" bigint,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "app_release_id_check" CHECK ("app"."app_release"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "app"."app_versions" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "app"."app_versions_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"version" integer NOT NULL,
	"status" text DEFAULT 'uploaded' NOT NULL,
	"bundle_path" text NOT NULL,
	"size_bytes" bigint NOT NULL,
	"sha256" text NOT NULL,
	"signature" text NOT NULL,
	"min_shell_api" integer NOT NULL,
	"notes" text,
	"download_key" text NOT NULL,
	"fail_reports" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	CONSTRAINT "app_versions_status_check" CHECK ("app"."app_versions"."status" in ('uploaded', 'live', 'withdrawn')),
	CONSTRAINT "app_versions_version_check" CHECK ("app"."app_versions"."version" >= 1),
	CONSTRAINT "app_versions_min_shell_api_check" CHECK ("app"."app_versions"."min_shell_api" >= 1),
	CONSTRAINT "app_versions_size_bytes_check" CHECK ("app"."app_versions"."size_bytes" >= 0),
	CONSTRAINT "app_versions_sha256_check" CHECK ("app"."app_versions"."sha256" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "app_versions_fail_reports_check" CHECK ("app"."app_versions"."fail_reports" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."users" ADD COLUMN "is_tester" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "app"."app_release" ADD CONSTRAINT "app_release_live_version_id_app_versions_id_fk" FOREIGN KEY ("live_version_id") REFERENCES "app"."app_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "app_versions_version_key" ON "app"."app_versions" USING btree ("version");