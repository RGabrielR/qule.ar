ALTER TABLE "direct_message" ADD COLUMN "photo_ai" text;--> statement-breakpoint
ALTER TABLE "group" ADD COLUMN "photo_ai" text;--> statement-breakpoint
ALTER TABLE "group_message" ADD COLUMN "photo_ai" text;--> statement-breakpoint
ALTER TABLE "photo" ADD COLUMN "ai" text;