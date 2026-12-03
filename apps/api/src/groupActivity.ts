import { and, eq, sql } from "drizzle-orm";
import { db, schema, type DB } from "./db/index.js";

const { group, groupMember } = schema;
type Tx = Pick<DB, "update">;

/**
 * Un mensaje salió publicado: el grupo sube en "Mis grupos" de todo el mundo y, para quien lo escribió, queda
 * leído (si no, su propio mensaje le marcaría el grupo como nuevo). Son dos escrituras por clave primaria, sin
 * mirar group_message. El general no se ordena ni cuenta como no leído, así que no se toca: es el grupo con más
 * mensajes y su fila ya es la más disputada.
 */
export async function markGroupPublished(row: { groupId: string; userId: string; scheduledAt: Date }, tx: Tx = db) {
  const at = sql`${row.scheduledAt.toISOString()}::timestamptz`;
  const touched = await tx.update(group)
    .set({ lastMessageAt: sql`greatest(coalesce(${group.lastMessageAt}, ${at}), ${at})` })
    .where(and(eq(group.id, row.groupId), eq(group.isGeneral, false)))
    .returning({ id: group.id });
  if (!touched.length) return;
  await tx.update(groupMember)
    .set({ lastReadAt: sql`greatest(${groupMember.lastReadAt}, ${at})` })
    .where(and(eq(groupMember.groupId, row.groupId), eq(groupMember.userId, row.userId)));
}

/** Leí el grupo hasta ahora. Una escritura por clave primaria; la web la manda como mucho cada pocos segundos. */
export async function markGroupRead(groupId: string, userId: string) {
  await db.update(groupMember)
    .set({ lastReadAt: sql`greatest(${groupMember.lastReadAt}, now())` })
    .where(and(eq(groupMember.groupId, groupId), eq(groupMember.userId, userId)));
}
