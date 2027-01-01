// "Sus grupos" en el perfil: los grupos de los que alguien es dueño, si eligió mostrarlos (profile.show_groups).
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { thumbUrl } from "./lib.js";
import { autoHiddenGroups } from "./moderation.js";
import { isResting } from "./openEntry.js";

const { group, groupMember } = schema;

/** Nadie puede crear más de 10 (MAX_OWNED), pero al irse un dueño se puede heredar alguno más. */
const OWNED_GROUPS_MAX = 20;

/**
 * Los grupos que hoy tiene a cargo, los de más gente primero: el que creó y dejó ya no es suyo. Solo lo que cualquiera
 * ve al explorar grupos. Quedan afuera el general y los que tampoco aparecen ahí: los dados de baja, los ocultos por
 * precaución y "Nadie brinda solo" mientras descansa.
 */
export async function ownedGroups(userId: string) {
  const members = sql<number>`(select count(*)::int from ${groupMember} gm where gm.group_id = ${group.id})`;
  const rows = await db.select({ id: group.id, name: group.name, photoKey: group.photoKey, photoExplicit: group.photoExplicit, memberCount: members })
    .from(groupMember)
    .innerJoin(group, eq(group.id, groupMember.groupId))
    .where(and(eq(groupMember.userId, userId), eq(groupMember.role, "owner"), eq(group.isGeneral, false), isNull(group.removedAt)))
    .orderBy(desc(members), asc(group.name), asc(group.id))
    .limit(OWNED_GROUPS_MAX);
  if (!rows.length) return [];
  const hidden = await autoHiddenGroups();
  return rows.filter((g) => !hidden.has(g.id) && !isResting(g.id))
    .map(({ photoKey, photoExplicit, ...g }) => ({ ...g, photo: thumbUrl(photoKey), ...(photoExplicit ? { photoExplicit: true } : {}) }));
}
