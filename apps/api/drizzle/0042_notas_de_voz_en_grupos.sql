ALTER TABLE "group" ADD COLUMN "audio_uploads_paused" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "group_message" ADD COLUMN "audio_key" text;--> statement-breakpoint
ALTER TABLE "group_message" ADD COLUMN "audio_seconds" integer;--> statement-breakpoint
ALTER TABLE "group_message" ADD COLUMN "audio_hidden_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "gm_audio_idx" ON "group_message" USING btree ("audio_key") WHERE "group_message"."audio_key" is not null;