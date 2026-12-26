CREATE TABLE "age_document" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"suspended_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"file_key" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"submitted_at" timestamp with time zone,
	"response" text,
	"reviewed_by" text,
	"reviewed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "age_document" ADD CONSTRAINT "age_document_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "age_document" ADD CONSTRAINT "age_document_reviewed_by_user_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "age_document_suspension_idx" ON "age_document" USING btree ("user_id","suspended_at");--> statement-breakpoint
CREATE INDEX "age_document_file_idx" ON "age_document" USING btree ("submitted_at") WHERE "age_document"."file_key" is not null;