CREATE TABLE "group_mention_recipient" (
	"message_id" text NOT NULL,
	"user_id" text NOT NULL,
	"group_id" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "group_mention_recipient_message_id_user_id_pk" PRIMARY KEY("message_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "group_mention_recipient" ADD CONSTRAINT "group_mention_recipient_message_id_group_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."group_message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_mention_recipient" ADD CONSTRAINT "group_mention_recipient_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_mention_recipient" ADD CONSTRAINT "group_mention_recipient_group_id_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."group"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gmr_user_at_idx" ON "group_mention_recipient" USING btree ("user_id","at");