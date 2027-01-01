CREATE TABLE "legal_hold" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"source" text NOT NULL,
	"name" text NOT NULL,
	"reason" text NOT NULL,
	"report_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"file_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"data" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"account_deleted_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"extended_at" timestamp with time zone,
	"warned_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "legal_hold" ADD CONSTRAINT "legal_hold_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "legal_hold_user_idx" ON "legal_hold" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "legal_hold_expires_idx" ON "legal_hold" USING btree ("expires_at");