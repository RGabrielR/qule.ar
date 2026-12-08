CREATE TABLE "suggestion" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"body" text,
	"title" text,
	"url" text,
	"claimed_at" timestamp with time zone,
	"published_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "suggestion_pending_idx" ON "suggestion" USING btree ("created_at") WHERE "suggestion"."published_at" is null;