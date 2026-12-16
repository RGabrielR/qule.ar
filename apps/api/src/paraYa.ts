// "Para ya": media hora, una vez por día, para avisar que estás con ganas ahora, con un texto corto y hasta tres
// fotos. Al terminar (solo o a mano) se borran el texto y las fotos, salvo lo que sea prueba de un reporte.
import { PARA_YA_MAX_PHOTOS, PARA_YA_MINUTES } from "@mortero/shared/paraYa";
import { and, asc, eq, gt, inArray, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { isBlocked, mediaOut } from "./lib.js";
import { deleteImageUnlessEvidence } from "./moderation.js";

const { paraYa, paraYaPhoto, profile } = schema;

/** Argentina está siempre en UTC-3: el día cambia a las 3:00 UTC. */
const AR_OFFSET_MS = 3 * 3_600_000;
export function argentinaDayStart(now = new Date()) {
  const local = new Date(now.getTime() - AR_OFFSET_MS);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + AR_OFFSET_MS);
}

export type ParaYaOut = { until: string; text: string | null; photos: ReturnType<typeof mediaOut>[] };

/**
 * Los que están activos ahora, de estas personas. No mira bloqueos: lo hace quien llama. En incógnito o con la cuenta
 * suspendida no se muestra a nadie (tu propio estado se pide con `own`).
 */
export async function activeParaYa(ids: string[], { own = false, now = new Date() } = {}) {
  const out = new Map<string, ParaYaOut>();
  if (!ids.length) return out;
  const rows = await db
    .select({ userId: paraYa.userId, body: paraYa.body, expiresAt: paraYa.expiresAt, key: paraYaPhoto.key, ai: paraYaPhoto.ai })
    .from(paraYa)
    .innerJoin(profile, eq(profile.userId, paraYa.userId))
    .leftJoin(paraYaPhoto, eq(paraYaPhoto.userId, paraYa.userId))
    .where(and(
      inArray(paraYa.userId, ids),
      gt(paraYa.expiresAt, now),
      own ? undefined : and(eq(profile.incognito, false), isNull(profile.suspendedAt)),
    ))
    .orderBy(asc(paraYaPhoto.createdAt));
  for (const r of rows) {
    const x = out.get(r.userId) ?? { until: r.expiresAt.toISOString(), text: r.body, photos: [] };
    if (r.key) x.photos.push(mediaOut({ key: r.key, kind: "photo", posterKey: null, seconds: null, ai: r.ai }));
    out.set(r.userId, x);
  }
  return out;
}

/** Lo mío: si está activo y si todavía tengo el turno de hoy. */
export async function myParaYa(userId: string, now = new Date()) {
  const [row] = await db.select().from(paraYa).where(eq(paraYa.userId, userId));
  const active = (await activeParaYa([userId], { own: true, now })).get(userId) ?? null;
  return { active, available: !active && (!row || row.startedAt < argentinaDayStart(now)) };
}

/** Arranca la media hora. false: ya usó el turno de hoy o sigue activo. */
export async function startParaYa(userId: string, body: string | null, now = new Date()) {
  // Si quedó algo del turno anterior sin limpiar, se va antes de empezar
  await endParaYa(userId, { onlyExpired: true, now });
  const expiresAt = new Date(now.getTime() + PARA_YA_MINUTES * 60_000);
  const rows = await db.insert(paraYa).values({ userId, startedAt: now, expiresAt, body })
    .onConflictDoUpdate({
      target: paraYa.userId,
      set: { startedAt: now, expiresAt, body },
      setWhere: and(lt(paraYa.startedAt, argentinaDayStart(now)), lte(paraYa.expiresAt, now)),
    })
    .returning({ id: paraYa.userId });
  return rows.length > 0;
}

/** Suma una foto ya guardada. false: no está activo o ya tiene el máximo (quien llama borra el archivo). */
export async function addParaYaPhoto(userId: string, key: string, ai: string | null, now = new Date()) {
  return db.transaction(async (tx) => {
    // Con la fila bloqueada, dos subidas a la vez no pasan el máximo ni se cruzan con el final
    const [row] = await tx.select().from(paraYa).where(and(eq(paraYa.userId, userId), gt(paraYa.expiresAt, now))).for("update");
    if (!row) return false;
    const photos = await tx.select({ key: paraYaPhoto.key }).from(paraYaPhoto).where(eq(paraYaPhoto.userId, userId));
    if (photos.length >= PARA_YA_MAX_PHOTOS) return false;
    await tx.insert(paraYaPhoto).values({ key, userId, ai });
    return true;
  });
}

/** Termina: borra el texto y las fotos. El turno del día queda usado. */
export async function endParaYa(userId: string, { onlyExpired = false, now = new Date() } = {}) {
  const keys = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(paraYa).where(eq(paraYa.userId, userId)).for("update");
    if (!row || (onlyExpired && row.expiresAt > now)) return [];
    await tx.update(paraYa).set({ body: null, ...(row.expiresAt > now && { expiresAt: now }) }).where(eq(paraYa.userId, userId));
    return tx.delete(paraYaPhoto).where(eq(paraYaPhoto.userId, userId)).returning({ key: paraYaPhoto.key });
  });
  for (const { key } of keys) await deleteImageUnlessEvidence(key);
}

/** Cada minuto: limpia los que vencieron y borra las filas de días anteriores. */
export async function sweepParaYa(now = new Date()) {
  const due = await db.select({ id: paraYa.userId }).from(paraYa).where(and(
    lte(paraYa.expiresAt, now),
    or(sql`${paraYa.body} is not null`, sql`exists (select 1 from para_ya_photo ph where ph.user_id = ${paraYa.userId})`),
  ));
  for (const { id } of due) await endParaYa(id, { onlyExpired: true, now });
  await db.delete(paraYa).where(and(
    lte(paraYa.expiresAt, now), lt(paraYa.startedAt, argentinaDayStart(now)),
    sql`not exists (select 1 from para_ya_photo ph where ph.user_id = ${paraYa.userId})`,
  ));
}

export const paraYaKeys = async (userId: string) =>
  (await db.select({ key: paraYaPhoto.key }).from(paraYaPhoto).where(eq(paraYaPhoto.userId, userId))).map((p) => p.key);

/** ¿Es una foto de un "para ya"? De quién, y si esta persona la puede ver ahora. null: no es de acá. */
export async function paraYaPhotoAccess(key: string, viewerId: string) {
  const [ph] = await db.select({ userId: paraYaPhoto.userId }).from(paraYaPhoto).where(eq(paraYaPhoto.key, key));
  if (!ph) return null;
  const mine = ph.userId === viewerId;
  const active = (await activeParaYa([ph.userId], { own: mine })).has(ph.userId);
  return { ownerId: ph.userId, visible: active && (mine || !(await isBlocked(viewerId, ph.userId))) };
}
