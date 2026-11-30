ALTER TABLE "app"."games" DROP CONSTRAINT "games_live_version_id_game_versions_id_fk";--> statement-breakpoint
ALTER TABLE "app"."games" DROP COLUMN "live_version_id";--> statement-breakpoint
DROP TABLE "app"."game_versions";
