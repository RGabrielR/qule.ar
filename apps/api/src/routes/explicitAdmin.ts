import { and, asc, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db, schema } from "../db/index.js";
import { explicitConfig } from "../explicit/index.js";
import { doubtfulFrom, summarize, type Decision } from "../explicit/calibration.js";
import { authorsFor, imageUrl, type AppEnv } from "../lib.js";
import { logActions, requireAccess } from "../staff.js";

const { photo } = schema;

/**
 * Moderación de la marca de fotos explícitas (ver src/explicit/). Solo corrige al modelo: la marca tapa la foto a
 * quien eligió no ver fotos explícitas y nada más. No es un reporte, no suma en el historial de nadie y no lleva a
 * ninguna medida. Se monta en /admin/explicit, detrás del permiso de reportes.
 */
export const explicitAdminRoutes = new Hono<AppEnv>();
explicitAdminRoutes.use("*", requireAccess("reports"));

/** Fotos por pedido: lo que se ve en la grilla de moderación y el máximo de una tanda. */
const PAGE = 100;

/**
 * `status=requested`: fotos que quien las subió pidió revisar (las más viejas primero).
 * `status=marked`: las últimas que marcó el modelo y nadie revisó, para corregir sin esperar un pedido.
 * `status=flagged`: las que alguien avisó que deberían estar tapadas (las más avisadas primero).
 * `status=doubtful`: las que el modelo casi marca y nadie revisó (las de puntaje más alto primero). No están tapadas:
 * sirven para saber si conviene bajar el puntaje mínimo (ver calibration.ts).
 */
const flagCount = sql<number>`(select count(*)::int from ${schema.explicitFlag} f where f.photo_id = ${photo.id})`;

const doubtful = () => and(
  eq(photo.explicit, false), isNull(photo.explicitReviewedAt), eq(photo.isPrivate, false),
  gte(photo.explicitScore, doubtfulFrom(explicitConfig.minScore)), lt(photo.explicitScore, explicitConfig.minScore),
);

explicitAdminRoutes.get("/", async (c) => {
  const q = c.req.query("status");
  const status = q === "marked" || q === "flagged" || q === "doubtful" ? q : "requested";
  const base = {
    id: photo.id, key: photo.key, userId: photo.userId, score: photo.explicitScore, checkedAt: photo.explicitCheckedAt,
    requestedAt: photo.explicitReviewRequestedAt, flaggedAt: photo.explicitFlaggedAt, flags: flagCount,
  };
  const rows = status === "requested"
    ? await db.select(base).from(photo)
        .where(and(isNotNull(photo.explicitReviewRequestedAt), eq(photo.isPrivate, false)))
        .orderBy(asc(photo.explicitReviewRequestedAt)).limit(PAGE)
    : status === "flagged"
    ? await db.select(base).from(photo)
        .where(and(isNotNull(photo.explicitFlaggedAt), eq(photo.isPrivate, false)))
        .orderBy(desc(flagCount), asc(photo.explicitFlaggedAt)).limit(PAGE)
    : status === "doubtful"
    ? await db.select(base).from(photo).where(doubtful())
        .orderBy(desc(photo.explicitScore), asc(photo.id)).limit(PAGE)
    : await db.select(base).from(photo)
        .where(and(eq(photo.explicit, true), isNull(photo.explicitReviewedAt), eq(photo.isPrivate, false)))
        .orderBy(desc(photo.explicitCheckedAt)).limit(PAGE);
  const people = await authorsFor(rows.map((r) => r.userId));
  c.header("Cache-Control", "no-store");
  return c.json(rows.map((r) => ({
    id: r.id,
    url: imageUrl(r.key),
    person: people.get(r.userId) ?? null,
    score: r.score,
    checkedAt: r.checkedAt?.toISOString() ?? null,
    requestedAt: r.requestedAt?.toISOString() ?? null,
    flaggedAt: r.flaggedAt?.toISOString() ?? null,
    flags: r.flags,
  })));
});

/** Cuánto se equivoca el modelo según lo que decidió moderación, y qué puntaje mínimo convendría (ver calibration.ts). */
explicitAdminRoutes.get("/calibration", async (c) => {
  c.header("Cache-Control", "no-store");
  // Las decisiones de moderación sobre fotos que el modelo ya vio (con puntaje)
  const rows = await db.select({ score: photo.explicitScore, explicit: photo.explicit, labels: photo.explicitLabels }).from(photo)
    .where(and(isNotNull(photo.explicitReviewedAt), isNotNull(photo.explicitScore)));
  const decisions: Decision[] = rows.map((r) => ({ score: r.score!, explicit: r.explicit, labels: r.labels ?? null }));
  const summary = summarize(decisions, explicitConfig.minScore);
  const pending = await db.$count(photo, doubtful());
  return c.json({ ...summary, doubtful: { ...summary.doubtful, pending } });
});

type Verdict = { id: string; explicit: boolean };

/**
 * Guarda lo que decidió moderación: `explicit: false` la destapa ("esto no es explícito"); `true` la deja tapada. El
 * modelo no la vuelve a tocar. Son las mismas consultas para una foto que para una tanda. Con `pendingOnly` no pisa lo
 * que otra persona del equipo decidió mientras se armaba la tanda. Devuelve cuántas se guardaron.
 */
async function decide(adminId: string, verdicts: Verdict[], pendingOnly: boolean) {
  return db.transaction(async (tx) => {
    const saved: Verdict[] = [];
    for (const explicit of [true, false]) {
      const ids = verdicts.filter((v) => v.explicit === explicit).map((v) => v.id);
      if (!ids.length) continue;
      const rows = await tx.update(photo)
        .set({ explicit, explicitReviewedAt: new Date(), explicitReviewedBy: adminId, explicitReviewRequestedAt: null, explicitFlaggedAt: null })
        .where(and(inArray(photo.id, ids), pendingOnly ? isNull(photo.explicitReviewedAt) : undefined))
        .returning({ id: photo.id });
      saved.push(...rows.map((r) => ({ id: r.id, explicit })));
    }
    if (!saved.length) return 0;
    // Ya decidió una persona: los avisos de quién la marcó no hacen falta más (datos mínimos). La calibración usa la foto
    await tx.delete(schema.explicitFlag).where(inArray(schema.explicitFlag.photoId, saved.map((v) => v.id)));
    // Va al registro con la foto como destino (no la cuenta): corregir la marca no es una medida sobre nadie
    await logActions(adminId, saved.map((v) => ({
      action: v.explicit ? "Foto explícita: confirmó la marca" : "Foto explícita: sacó la marca", targetId: v.id,
    })), tx);
    return saved.length;
  });
}

const batch = z.object({ decisions: z.array(z.object({ id: z.string().min(1).max(100), explicit: z.boolean() })).min(1).max(PAGE) });

/** Una tanda de decisiones en un solo pedido. `skipped`: las que ya no están o ya decidió otra persona del equipo. */
explicitAdminRoutes.post("/", async (c) => {
  const parsed = batch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: `Mandá entre 1 y ${PAGE} fotos por tanda` });
  // Si una foto viene dos veces, vale la última
  const verdicts = [...new Map(parsed.data.decisions.map((d) => [d.id, d])).values()];
  const saved = await decide(c.get("user").id, verdicts, true);
  return c.json({ saved, skipped: verdicts.length - saved });
});

/** Una sola foto. La pantalla manda tandas; esto queda para quien todavía tiene abierta la versión anterior. */
explicitAdminRoutes.post("/:id", async (c) => {
  const parsed = z.object({ explicit: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new HTTPException(400, { message: "Falta si es explícita o no" });
  const saved = await decide(c.get("user").id, [{ id: c.req.param("id"), explicit: parsed.data.explicit }], false);
  if (!saved) throw new HTTPException(404, { message: "Esa foto ya no está" });
  return c.json({ ok: true });
});
