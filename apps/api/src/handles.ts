import { createHmac, hkdfSync } from "node:crypto";
import { HANDLE_TAKEN, isHandle } from "@mortero/shared/handle";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { dataKey } from "./crypt.js";
import { db, schema } from "./db/index.js";
import { authorsFor, isBlocked } from "./lib.js";
import { autoHiddenUsers } from "./moderation.js";
import { isSuspended } from "./suspensionStatus.js";

const { handleClaim, profile } = schema;
const HANDLE_ALREADY_SET = "Ya elegiste tu usuario y no se puede cambiar.";

let key: Buffer | undefined;
/** Huella de un usuario: con la clave del servidor, así con la base sola no se puede saber cuál era. */
function handleHash(handle: string) {
  key ??= Buffer.from(hkdfSync("sha256", dataKey(), Buffer.alloc(0), "qule-usuarios-v1", 32));
  return createHmac("sha256", key).update(handle).digest("hex");
}

/**
 * Elegir el usuario, una sola vez. Primero se anota la huella en `handle_claim`, de donde no sale nunca: así el de una
 * cuenta borrada no lo puede tomar otra persona y recibir a quien abra los links viejos. Si dos lo piden a la vez, decide la base.
 */
export async function claimHandle(userId: string, handle: string) {
  const current = async () => (await db.select({ handle: profile.handle }).from(profile).where(eq(profile.userId, userId)))[0]?.handle;
  const saved = await db.transaction(async (tx) => {
    const [claimed] = await tx.insert(handleClaim).values({ hash: handleHash(handle) }).onConflictDoNothing().returning();
    if (!claimed) return false;
    const [mine] = await tx.update(profile).set({ handle, updatedAt: new Date() })
      .where(and(eq(profile.userId, userId), isNull(profile.handle))).returning({ id: profile.userId });
    // Ya tenía uno: se deshace todo, para no dejar reservado el que no se usó
    if (!mine) throw new HTTPException(409, { message: HANDLE_ALREADY_SET });
    return true;
  });
  if (saved) return;
  const mine = await current();
  // El mismo pedido dos veces (se cortó la conexión antes de la respuesta): ya está
  if (mine === handle) return;
  throw new HTTPException(409, { message: mine ? HANDLE_ALREADY_SET : HANDLE_TAKEN });
}

/**
 * La persona con ese usuario exacto, o null. Que no exista, que haya un bloqueo, que esté suspendida u oculta por
 * reportes urgentes da lo mismo: no se cuenta cuál es el caso. En incógnito sí aparece: el usuario lo compartió ella.
 */
export async function personByHandle(viewerId: string, handle: string) {
  if (!isHandle(handle)) return null;
  const [p] = await db.select({ id: profile.userId, suspendedAt: profile.suspendedAt, suspendedUntil: profile.suspendedUntil })
    .from(profile).where(eq(profile.handle, handle));
  if (!p) return null;
  if (p.id !== viewerId && (isSuspended(p) || (await isBlocked(viewerId, p.id)) || (await autoHiddenUsers()).has(p.id))) return null;
  return (await authorsFor([p.id], { handle: true })).get(p.id) ?? null;
}

/**
 * Moderación le saca el usuario a alguien (se hace pasar por otra persona, o puso su nombre real y pidió sacarlo).
 * Puede elegir otro, también una sola vez. El anterior no vuelve a quedar libre. Devuelve si tenía uno.
 */
export async function resetHandle(userId: string) {
  const rows = await db.update(profile).set({ handle: null, updatedAt: new Date() })
    .where(and(eq(profile.userId, userId), isNotNull(profile.handle))).returning({ id: profile.userId });
  return rows.length > 0;
}
