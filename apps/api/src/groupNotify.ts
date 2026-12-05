import { and, eq, exists, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { hasGroupMembership, noGroupMemberBlock } from "./groupMentions.js";
import { pushTo, wantsNotice } from "./push.js";
import { hit } from "./shared.js";

const { group, groupMember, groupMessage, profile, pushSubscription } = schema;

/** Como mucho un aviso de "mensajes nuevos" por grupo y persona cada este tiempo, para no saturar. */
const GROUP_PUSH_EVERY_MS = 10 * 60_000;

/**
 * Avisa por push que hay un mensaje nuevo en un grupo (ya publicado, no en cola).
 * - A quien le respondieron: siempre, aunque tenga el grupo silenciado.
 * - A quien mencionaron: si dejó habilitados los avisos del grupo.
 * - Al resto: si no silenció el grupo, como mucho una vez cada 10 minutos.
 * Los textos no dicen el grupo ni quién escribió: se ven en la pantalla bloqueada.
 */
export async function notifyGroupMessage(msg: typeof groupMessage.$inferSelect) {
  let repliedTo: string | null = null;
  if (msg.replyToId) {
    const [orig] = await db.select({ userId: groupMessage.userId }).from(groupMessage).where(eq(groupMessage.id, msg.replyToId));
    repliedTo = orig?.userId ?? null;
  }

  const members = await groupPushRecipients(msg, repliedTo, msg.mentions.map(({ userId }) => userId));

  const url = `/grupos/${msg.groupId}`;
  for (const m of members) {
    // Se cuenta para todos los procesos del API juntos (ver shared.ts)
    const key = `grppush:${m.userId}:${msg.groupId}`;
    if (m.userId === repliedTo && (!m.mentioned || await wantsNotice(m.userId, "respuestas"))) {
      await hit(key, 1, GROUP_PUSH_EVERY_MS, true);
      pushTo(m.userId, { title: "Te respondieron en un grupo", body: "Abrí el grupo para ver la respuesta.", url, kind: "respuestas", tag: `grp-${msg.groupId}` }).catch(() => {});
      continue;
    }
    if (m.mentioned) {
      await hit(key, 1, GROUP_PUSH_EVERY_MS, true);
      pushTo(m.userId, { title: "Te mencionaron en un grupo", body: "Abrí el grupo para ver el mensaje.", url, kind: "grupos", tag: `mention-${msg.groupId}` }).catch(() => {});
      continue;
    }
    if (!(await hit(key, 1, GROUP_PUSH_EVERY_MS))) continue;
    pushTo(m.userId, { title: "Mensajes nuevos en un grupo", body: "Abrí el grupo para leerlos.", url, kind: "grupos", tag: `grp-${msg.groupId}` }).catch(() => {});
  }
}

/**
 * A quiénes les puede llegar el aviso de un mensaje de grupo.
 * El filtro va en la base: el grupo General tiene decenas de miles de miembros y traerlos a todos para
 * quedarse con unos pocos cargaba mucho el servidor con cada mensaje.
 * Quedan quienes tienen alguna suscripción, no silenciaron el grupo (salvo a quien le respondieron)
 * y no tienen un bloqueo con quien escribió, en ningún sentido.
 */
export function groupPushRecipients(msg: { groupId: string; userId: string }, repliedTo: string | null, mentionedIds: string[] = []) {
  const mentioned = mentionedIds.length ? and(
    eq(groupMember.muted, false),
    inArray(groupMember.userId, [...new Set(mentionedIds)]),
    hasGroupMembership(msg.groupId, msg.userId),
    exists(db.select({ one: sql`1` }).from(profile)
      .where(and(eq(profile.userId, groupMember.userId), isNull(profile.suspendedAt)))),
    exists(db.select({ one: sql`1` }).from(group)
      .where(and(eq(group.id, msg.groupId), isNull(group.removedAt)))),
  ) : sql`false`;
  return db
    .select({ userId: groupMember.userId, mentioned: sql<boolean>`(${mentioned})` })
    .from(groupMember)
    .where(and(
      eq(groupMember.groupId, msg.groupId),
      ne(groupMember.userId, msg.userId),
      repliedTo ? or(eq(groupMember.muted, false), eq(groupMember.userId, repliedTo)) : eq(groupMember.muted, false),
      exists(db.select({ one: sql`1` }).from(pushSubscription).where(eq(pushSubscription.userId, groupMember.userId))),
      noGroupMemberBlock(msg.userId),
    ));
}
