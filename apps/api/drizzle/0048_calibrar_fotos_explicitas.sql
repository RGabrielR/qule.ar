CREATE TABLE "explicit_flag" (
	"photo_id" text NOT NULL,
	"user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "explicit_flag_photo_id_user_id_pk" PRIMARY KEY("photo_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "photo" ADD COLUMN "explicit_flagged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "photo" ADD COLUMN "explicit_labels" jsonb;--> statement-breakpoint
ALTER TABLE "explicit_flag" ADD CONSTRAINT "explicit_flag_photo_id_photo_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."photo"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "explicit_flag" ADD CONSTRAINT "explicit_flag_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photo_explicit_flag_idx" ON "photo" USING btree ("explicit_flagged_at") WHERE "photo"."explicit_flagged_at" is not null;--> statement-breakpoint
CREATE INDEX "photo_explicit_reviewed_idx" ON "photo" USING btree ("explicit_reviewed_at") WHERE "photo"."explicit_reviewed_at" is not null;