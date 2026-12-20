import { and, eq, isNull, lte, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";

/** Un grupo puede mandar fotos si cumple cualquiera de estas condiciones. Están contadas en docs/FOTOS-GRUPOS.md. */
export const GROUP_PHOTO_CRITERIA = [
  { members: 100, days: 7 },
  { members: 50, days: 15 },
];

/**
 * Habilita las fotos en los grupos que ya cumplen el criterio. La marca queda aunque después el grupo se achique.
 * Corre en el líder, al arrancar y cada hora. Devuelve cuántos grupos habilitó.
 */
export async function enableGroupPhotos(now = new Date()) {
  const { group, groupMember } = schema;
  const members = sql<number>`(select count(*) from ${groupMember} where ${groupMember.groupId} = ${group.id})`;
  const rows = await db.update(group).set({ photosEnabledAt: now }).where(and(
    isNull(group.photosEnabledAt), isNull(group.removedAt), eq(group.isGeneral, false),
    or(...GROUP_PHOTO_CRITERIA.map((rule) => and(
      lte(group.createdAt, new Date(now.getTime() - rule.days * 86_400_000)),
      sql`${members} >= ${rule.members}`,
    ))),
  )).returning({ id: group.id });
  return rows.length;
}
