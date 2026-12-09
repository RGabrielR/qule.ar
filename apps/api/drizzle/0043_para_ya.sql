CREATE TABLE "para_ya" (
	"user_id" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"body" text
);
--> statement-breakpoint
CREATE TABLE "para_ya_photo" (
	"key" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"ai" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "para_ya" ADD CONSTRAINT "para_ya_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "para_ya_photo" ADD CONSTRAINT "para_ya_photo_user_id_para_ya_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."para_ya"("user_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "para_ya_photo_user_idx" ON "para_ya_photo" USING btree ("user_id");