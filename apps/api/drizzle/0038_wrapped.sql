CREATE TABLE "wrapped_ballot" (
	"edition" text NOT NULL,
	"category_id" text NOT NULL,
	"user_id" text NOT NULL,
	CONSTRAINT "wrapped_ballot_edition_category_id_user_id_pk" PRIMARY KEY("edition","category_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "wrapped_tally" (
	"edition" text NOT NULL,
	"category_id" text NOT NULL,
	"option_id" text NOT NULL,
	"votes" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "wrapped_tally_edition_category_id_option_id_pk" PRIMARY KEY("edition","category_id","option_id")
);
--> statement-breakpoint
ALTER TABLE "wrapped_ballot" ADD CONSTRAINT "wrapped_ballot_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;