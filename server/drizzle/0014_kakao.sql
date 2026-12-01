CREATE TABLE "app"."kakao_unlinks" (
	"subject" text PRIMARY KEY NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_tried_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "kakao_unlinks_attempts_check" CHECK ("app"."kakao_unlinks"."attempts" >= 0)
);
--> statement-breakpoint
ALTER TABLE "app"."user_identities" DROP CONSTRAINT "user_identities_provider_check";--> statement-breakpoint
ALTER TABLE "app"."user_identities" ADD CONSTRAINT "user_identities_provider_check" CHECK ("app"."user_identities"."provider" in ('guest', 'google', 'kakao', 'apple'));