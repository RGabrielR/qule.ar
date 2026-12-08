// "Pa' qulear": media hora, una vez por día, para avisar que estás con ganas ahora, con un texto corto y hasta tres
// fotos. Al terminar (solo o a mano) se borran el texto y las fotos, salvo lo que sea prueba de un reporte.
import { PA_QULEAR_MAX_PHOTOS, PA_QULEAR_MINUTES } from "@mortero/shared/paQulear";
import { and, asc, eq, gt, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { isBlocked, mediaOut } from "./lib.js";
import { deleteImageUnlessEvidence } from "./moderation.js";

const { paQulear, paQulearPhoto, profile } = schema;

/** Argentina está siempre en UTC-3: el día cambia a las 3:00 UTC. */
const AR_OFFSET_MS = 3 * 3_600_000;
export function argentinaDayStart(now = new Date()) {
  const local = new Date(now.getTime() - AR_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + AR_OFFSET_MS);
}

export type PaQulearOut = { until: string; text: string | null; photos: ReturnType<typeof mediaOut>[] };

/**
 * Los que están activos ahora, de estas personas. No mira bloqueos: lo hace quien llama. En incógnito o con la cuenta
 * suspendida no se muestra a nadie (tu propio estado se pide con `own`).
 */
export async function activePaQulear(ids: string[], { own = false, now = new Date() } = {}) {
  const out = new Map<string, PaQulearOut>();
  if (!ids.length) return out;
  const rows = await db
    .select({ userId: paQulear.userId, body: paQulear.body, expiresAt: paQulear.expiresAt, key: paQulearPhoto.key, ai: paQulearPhoto.ai })
    .from(paQulear)
    .innerJoin(profile, eq(profile.userId, paQulear.userId))
    .leftJoin(paQulearPhoto, eq(paQulearPhoto.userId, paQulear.userId))
    .where(and(
      inArray(paQulear.userId, ids),
      gt(paQulear.expiresAt, now),
      own ? undefined : and(eq(profile.incognito, false), isNull(profile.suspendedAt)),
    ))
    .orderBy(asc(paQulearPhoto.createdAt));
  for (const r of rows) {
    const x = out.get(r.userId) ?? { until: r.expiresAt.toISOString(), text: r.body, photos: [] };
    if (r.key) x.photos.push(mediaOut({ key: r.key, kind: "photo", posterKey: null, seconds: null, ai: r.ai }));
    out.set(r.userId, x);
  }
  return out;
}

/** Lo mío: si está activo y si todavía tengo el turno de hoy. */
export async function myPaQulear(userId: string, now = new Date()) {
  const [row] = await db.select().from(paQulear).where(eq(paQulear.userId, userId));
  const active = (await activePaQulear([userId], { own: true, now })).get(userId) ?? null;
  return { active, available: !active && (!row || row.startedAt < argentinaDayStart(now)) };
}

/** Arranca la media hora. false: ya usó el turno de hoy o sigue activo. */
export async function startPaQulear(userId: string, body: string | null, now = new Date()) {
  // Si quedó algo del turno anterior sin limpiar, se va antes de empezar
  await endPaQulear(userId, { onlyExpired: true, now });
  const expiresAt = new Date(now.getTime() + PA_QULEAR_MINUTES * 60_000);
  const rows = await db.insert(paQulear).values({ userId, startedAt: now, expiresAt, body })
    .onConflictDoUpdate({
      target: paQulear.userId,
      set: { startedAt: now, expiresAt, body },
      setWhere: and(lt(paQulear.startedAt, argentinaDayStart(now)), lte(paQulear.expiresAt, now)),
    })
    .returning({ id: paQulear.userId });
  return rows.length > 0;
}

/** Suma una foto ya guardada. false: no está activo o ya tiene el máximo (quien llama borra el archivo). */
export async function addPaQulearPhoto(userId: string, key: string, ai: string | null, now = new Date()) {
  return db.transaction(async (tx) => {
    // Con la fila bloqueada, dos subidas a la vez no pasan el máximo ni se cruzan con el final
    const [row] = await tx.select().from(paQulear).where(and(eq(paQulear.userId, userId), gt(paQulear.expiresAt, now))).for("update");
    if (!row) return false;
    const photos = await tx.select({ key: paQulearPhoto.key }).from(paQulearPhoto).where(eq(paQulearPhoto.userId, userId));
    if (photos.length >= PA_QULEAR_MAX_PHOTOS) return false;
    await tx.insert(paQulearPhoto).values({ key, userId, ai });
    return true;
  });
}

/** Termina: borra el texto y las fotos. El turno del día queda usado. */
export async function endPaQulear(userId: string, { onlyExpired = false, now = new Date() } = {}) {
  const keys = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(paQulear).where(eq(paQulear.userId, userId)).for("update");
    if (!row || (onlyExpired && row.expiresAt > now)) return [];
    await tx.update(paQulear).set({ body: null, ...(row.expiresAt > now && { expiresAt: now }) }).where(eq(paQulear.userId, userId));
    return tx.delete(paQulearPhoto).where(eq(paQulearPhoto.userId, userId)).returning({ key: paQulearPhoto.key });
  });
  for (const { key } of keys) await deleteImageUnlessEvidence(key);
}

/** Cada minuto: limpia los que vencieron y borra las filas de días anteriores. */
export async function sweepPaQulear(now = new Date()) {
  const due = await db.select({ id: paQulear.userId }).from(paQulear).where(and(
    lte(paQulear.expiresAt, now),
    or(sql`${paQulear.body} is not null`, sql`exists (select 1 from pa_qulear_photo ph where ph.user_id = ${paQulear.userId})`),
  ));
  for (const { id } of due) await endPaQulear(id, { onlyExpired: true, now });
  await db.delete(paQulear).where(and(
    lte(paQulear.expiresAt, now), lt(paQulear.startedAt, argentinaDayStart(now)),
    sql`not exists (select 1 from pa_qulear_photo ph where ph.user_id = ${paQulear.userId})`,
  ));
}

export const paQulearKeys = async (userId: string) =>
  (await db.select({ key: paQulearPhoto.key }).from(paQulearPhoto).where(eq(paQulearPhoto.userId, userId))).map((p) => p.key);

/** ¿Es una foto de un "pa' qulear"? De quién, y si esta persona la puede ver ahora. null: no es de acá. */
export async function paQulearPhotoAccess(key: string, viewerId: string) {
  const [ph] = await db.select({ userId: paQulearPhoto.userId }).from(paQulearPhoto).where(eq(paQulearPhoto.key, key));
  if (!ph) return null;
  const mine = ph.userId === viewerId;
  const active = (await activePaQulear([ph.userId], { own: mine })).has(ph.userId);
  return { ownerId: ph.userId, visible: active && (mine || !(await isBlocked(viewerId, ph.userId))) };
}
