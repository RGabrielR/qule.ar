CREATE TABLE "file_deletion" (
	"key" text PRIMARY KEY NOT NULL,
	"reason" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "file_deletion_due_idx" ON "file_deletion" USING btree ("next_attempt_at");