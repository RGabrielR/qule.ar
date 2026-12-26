// "Nadie brinda solo" descansa entre noche y noche (discusión 471). El grupo es para Nochebuena y Navidad, y para el
// 31 y el 1: si quedara abierto con todo lo que se habló, sería un grupo más. Pasada cada noche:
//
// - Se borran los mensajes, con sus fotos y audios. Los que son prueba de un reporte no se borran: se ocultan del
//   chat y quedan para moderación, como cualquier mensaje borrado.
// - Salen todas las personas, salvo quien lo administra (dueño y moderadores): la estructura queda para la próxima.
// - Se cancelan las solicitudes y las invitaciones sin responder. Las rechazadas y las expulsiones quedan: con ellas
//   se decide quién entra directo la próxima noche (ver openEntry.ts).
// - Mientras descansa no aparece en Explorar y no se puede pedir entrar ni invitar. Quien abre el link ve un
//   agradecimiento y cuándo vuelve.
//
// Corre al arrancar y cada hora en el líder (server.ts). Si no hay nada que limpiar, no hace nada.
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { deleteImageUnlessEvidence, KEPT } from "./moderation.js";
import { isOpenEntryDay, nochebuenaGroupId } from "./openEntry.js";
import { emitToUser, syncGroupRoom } from "./realtime.js";
import { forgetMemberCount } from "./routes/groups.js";

const { group, groupInvite, groupJoinRequest, groupMember, groupMessage, reaction, report } = schema;
const ADMINS = ["owner", "moderator"];

export type RestResult = { messages: number; kept: number; members: number };

export async function restNochebuenaGroup(now = new Date()): Promise<RestResult | null> {
  const groupId = nochebuenaGroupId();
  if (!groupId || isOpenEntryDay(now)) return null;

  const done = await db.transaction(async (tx) => {
    const [g] = await tx.select({ id: group.id }).from(group).where(eq(group.id, groupId)).for("update");
    if (!g) return null;
    const [{ messages }] = await tx.select({ messages: sql<number>`count(*)::int` }).from(groupMessage)
      .where(and(eq(groupMessage.groupId, groupId), notInArray(groupMessage.status, ["deleted"])));
    const [{ guests }] = await tx.select({ guests: sql<number>`count(*)::int` }).from(groupMember)
      .where(and(eq(groupMember.groupId, groupId), notInArray(groupMember.role, ADMINS)));
    if (!messages && !guests) return null;

    // Los mensajes que son prueba de un reporte abierto o que terminó en una medida
    const evidence = (await tx.select({ id: report.messageId }).from(report).where(and(
      eq(report.messageKind, "group"),
      inArray(report.status, KEPT),
      sql`${report.messageId} in (select id from ${groupMessage} where ${groupMessage.groupId} = ${groupId})`,
    ))).flatMap((r) => (r.id ? [r.id] : []));
    const notEvidence = evidence.length ? notInArray(groupMessage.id, evidence) : undefined;

    const gone = await tx.delete(groupMessage).where(and(eq(groupMessage.groupId, groupId), notEvidence))
      .returning({ id: groupMessage.id, photo: groupMessage.photoKey, audio: groupMessage.audioKey });
    if (gone.length) await tx.delete(reaction).where(and(eq(reaction.scope, "group"), inArray(reaction.messageId, gone.map((m) => m.id))));
    if (evidence.length) {
      await tx.update(groupMessage).set({ status: "deleted" })
        .where(and(inArray(groupMessage.id, evidence), notInArray(groupMessage.status, ["deleted"])));
    }
    const removed = await tx.delete(groupMember)
      .where(and(eq(groupMember.groupId, groupId), notInArray(groupMember.role, ADMINS)))
      .returning({ userId: groupMember.userId });
    await tx.delete(groupJoinRequest).where(and(eq(groupJoinRequest.groupId, groupId), eq(groupJoinRequest.status, "pending")));
    await tx.delete(groupInvite).where(and(eq(groupInvite.groupId, groupId), eq(groupInvite.status, "pending")));
    // Sin mensajes no tiene "último mensaje": no aparece como activo en las listas de quien lo administra
    await tx.update(group).set({ lastMessageAt: null }).where(eq(group.id, groupId));
    return { gone, removed: removed.map((m) => m.userId), kept: evidence.length };
  });
  if (!done) return null;

  for (const userId of done.removed) {
    syncGroupRoom(userId, groupId, false);
    emitToUser(userId, "group:gone", { groupId });
  }
  forgetMemberCount(groupId);
  for (const { photo, audio } of done.gone) {
    if (photo) await deleteImageUnlessEvidence(photo);
    if (audio) await deleteImageUnlessEvidence(audio);
  }
  return { messages: done.gone.length, kept: done.kept, members: done.removed.length };
}
