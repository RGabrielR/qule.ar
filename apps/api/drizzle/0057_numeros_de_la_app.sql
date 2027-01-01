CREATE TABLE "metric_daily" (
	"day" date PRIMARY KEY NOT NULL,
	"data" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "timing_daily" (
	"day" date NOT NULL,
	"screen" text NOT NULL,
	"up_to" integer NOT NULL,
	"times" integer NOT NULL,
	CONSTRAINT "timing_daily_day_screen_up_to_pk" PRIMARY KEY("day","screen","up_to")
);
--> statement-breakpoint
CREATE TABLE "trip_daily" (
	"day" date NOT NULL,
	"route" text NOT NULL,
	"total" integer NOT NULL,
	"rejected" integer NOT NULL,
	"limited" integer NOT NULL,
	"failed" integer NOT NULL,
	"slow" integer NOT NULL,
	CONSTRAINT "trip_daily_day_route_pk" PRIMARY KEY("day","route")
);
