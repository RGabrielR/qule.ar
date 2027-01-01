CREATE TABLE "handle_claim" (
	"hash" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profile" ADD COLUMN "handle" varchar(20);--> statement-breakpoint
ALTER TABLE "profile" ADD CONSTRAINT "profile_handle_unique" UNIQUE("handle");