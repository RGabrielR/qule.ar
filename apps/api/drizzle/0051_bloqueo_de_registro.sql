CREATE TABLE "signup_block" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"suspended_at" timestamp with time zone NOT NULL,
	"kind" text NOT NULL,
	"fingerprint" text NOT NULL,
	"expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "signup_block" ADD CONSTRAINT "signup_block_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "signup_block_fingerprint_idx" ON "signup_block" USING btree ("fingerprint");--> statement-breakpoint
CREATE INDEX "signup_block_user_idx" ON "signup_block" USING btree ("user_id");