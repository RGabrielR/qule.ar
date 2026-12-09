CREATE TABLE "story" (
	"id" text PRIMARY KEY NOT NULL,
	"author_id" text NOT NULL,
	"key" text NOT NULL,
	"idempotency_key" text,
	"ai" text,
	"explicit_checked_at" timestamp with time zone,
	"explicit_score" real,
	"explicit" boolean DEFAULT false NOT NULL,
	"explicit_review_requested_at" timestamp with time zone,
	"explicit_reviewed_at" timestamp with time zone,
	"explicit_reviewed_by" text,
	"expires_at" timestamp with time zone NOT NULL,
	"hidden_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "story" ADD CONSTRAINT "story_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story" ADD CONSTRAINT "story_explicit_reviewed_by_user_id_fk" FOREIGN KEY ("explicit_reviewed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "story_author_idempotency_idx" ON "story" USING btree ("author_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "story_author_idx" ON "story" USING btree ("author_id","created_at");--> statement-breakpoint
CREATE INDEX "story_created_idx" ON "story" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "story_expiry_idx" ON "story" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "story_key_idx" ON "story" USING btree ("key");