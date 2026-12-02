ALTER TABLE "group" ADD COLUMN "last_message_at" timestamp with time zone;--> statement-breakpoint
-- now() se evalúa una sola vez: la columna entra sin reescribir la tabla y quien ya estaba en un grupo arranca
-- con todo leído (no aparecen todos sus grupos como nuevos el día del despliegue).
ALTER TABLE "group_member" ADD COLUMN "last_read_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Último mensaje publicado de cada grupo (menos el general). Cada max() es una búsqueda en gm_group_sched_idx.
UPDATE "group" SET "last_message_at" = (
  SELECT max("scheduled_at") FROM "group_message"
  WHERE "group_message"."group_id" = "group"."id" AND "group_message"."status" = 'published'
) WHERE "is_general" = false;
