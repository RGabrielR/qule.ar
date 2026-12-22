CREATE TABLE "file_deletion" (
	"key" text PRIMARY KEY NOT NULL,
	"reason" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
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
CREATE TABLE "story_reaction" (
	"story_id" text NOT NULL,
	"user_id" text NOT NULL,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_reaction_story_id_user_id_pk" PRIMARY KEY("story_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "direct_message" ADD COLUMN "story_id" text;--> statement-breakpoint
ALTER TABLE "story" ADD CONSTRAINT "story_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story" ADD CONSTRAINT "story_explicit_reviewed_by_user_id_fk" FOREIGN KEY ("explicit_reviewed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_reaction" ADD CONSTRAINT "story_reaction_story_id_story_id_fk" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_reaction" ADD CONSTRAINT "story_reaction_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "file_deletion_due_idx" ON "file_deletion" USING btree ("next_attempt_at");--> statement-breakpoint
CREATE UNIQUE INDEX "story_author_idempotency_idx" ON "story" USING btree ("author_id","idempotency_key");--> statement-breakpoint
CREATE INDEX "story_author_idx" ON "story" USING btree ("author_id","created_at");--> statement-breakpoint
CREATE INDEX "story_created_idx" ON "story" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "story_expiry_idx" ON "story" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "story_key_idx" ON "story" USING btree ("key");--> statement-breakpoint
CREATE INDEX "story_reaction_user_idx" ON "story_reaction" USING btree ("user_id");