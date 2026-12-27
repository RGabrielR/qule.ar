CREATE TABLE "timing_daily" (
	"day" date NOT NULL,
	"screen" text NOT NULL,
	"up_to" integer NOT NULL,
	"times" integer NOT NULL,
	CONSTRAINT "timing_daily_day_screen_up_to_pk" PRIMARY KEY("day","screen","up_to")
);
