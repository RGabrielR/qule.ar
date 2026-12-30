// Temas y zona de los grupos que ya existían antes de que hubiera temas: se les ponen una sola vez, según su nombre y
// su descripción (reglas en packages/shared/src/groupTopics.ts). Quien administra el grupo los puede cambiar después,
// y no se vuelven a tocar. Los grupos nuevos ya los reciben al crearse.
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { withAutoTags } from "./routes/groups.js";

const { group } = schema;

export async function tagExistingGroups() {
  const pending = await db.select({ id: group.id, name: group.name, description: group.description, tags: group.tags }).from(group)
    .where(and(isNull(group.topicsSetAt), eq(group.isGeneral, false)));
  let tagged = 0;
  for (const g of pending) {
    const tags = withAutoTags(g.name, g.description, g.tags);
    // Si justo el dueño guardó las suyas, quedan las del dueño
    const done = await db.update(group).set({ tags, topicsSetAt: new Date() })
      .where(and(eq(group.id, g.id), isNull(group.topicsSetAt))).returning({ id: group.id });
    if (done.length && tags.length > g.tags.length) tagged++;
  }
  return tagged;
}
