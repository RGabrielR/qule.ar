ALTER TABLE "group" ADD COLUMN "photo_explicit" boolean;--> statement-breakpoint
ALTER TABLE "group_message" ADD COLUMN "photo_explicit" boolean;--> statement-breakpoint
CREATE INDEX "group_photo_explicit_queue_idx" ON "group" USING btree ("created_at") WHERE "group"."photo_key" is not null and "group"."photo_explicit" is null;--> statement-breakpoint
CREATE INDEX "gm_photo_explicit_queue_idx" ON "group_message" USING btree ("created_at") WHERE "group_message"."photo_key" is not null and "group_message"."photo_explicit" is null;