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
