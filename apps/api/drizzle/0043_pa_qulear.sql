CREATE TABLE "pa_qulear" (
	"user_id" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"body" text
);
--> statement-breakpoint
CREATE TABLE "pa_qulear_photo" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"ai" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "pa_qulear" ADD CONSTRAINT "pa_qulear_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "pa_qulear_photo" ADD CONSTRAINT "pa_qulear_photo_user_id_pa_qulear_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."pa_qulear"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pa_qulear_photo_user_idx" ON "pa_qulear_photo" USING btree ("user_id");