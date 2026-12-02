ALTER TABLE "group" ADD COLUMN "last_message_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "group_member" ADD COLUMN "last_read_at" timestamp with time zone DEFAULT now() NOT NULL;