// "Nadie brinda solo" descansa entre noche y noche (discusión 471). El grupo es para Nochebuena y Navidad, y para el
// 31 y el 1: si quedara abierto con todo lo que se habló, sería un grupo más. Pasada cada noche:
//
// - Se borran los mensajes, con sus fotos y audios. Los que son prueba de un reporte no se borran: se ocultan del
//   chat y quedan para moderación, como cualquier mensaje borrado.
// - La gente queda adentro: quien estuvo en Navidad lo encuentra solo el 31, sin volver a pedir.
// - Se cancelan las solicitudes y las invitaciones sin responder. Las rechazadas y las expulsiones quedan: con ellas
//   se decide quién entra directo la próxima noche (ver openEntry.ts).
// - Mientras descansa está oculto para todo el mundo: no aparece en Grupos ni en Explorar, y no se puede leer,
//   escribir, pedir entrar ni invitar. Quien abre el link ve un agradecimiento y cuándo vuelve.
//
// Corre al arrancar y cada minuto en el líder (server.ts). Si no hay nada que limpiar, no hace nada.
import { and, eq, inArray, notInArray, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { deleteImageUnlessEvidence, KEPT } from "./moderation.js";
import { isResting, nochebuenaGroupId } from "./openEntry.js";
import { emitToGroupRoom } from "./realtime.js";

const { group, groupInvite, groupJoinRequest, groupMessage, reaction, report } = schema;

export type RestResult = { messages: number; kept: number };

export async function restNochebuenaGroup(now = new Date()): Promise<RestResult | null> {
  const groupId = nochebuenaGroupId();
  if (!groupId || !isResting(groupId, now)) return null;

  const done = await db.transaction(async (tx) => {
    const [g] = await tx.select({ id: group.id }).from(group).where(eq(group.id, groupId)).for("update");
    if (!g) return null;
    const [{ messages }] = await tx.select({ messages: sql<number>`count(*)::int` }).from(groupMessage)
      .where(and(eq(groupMessage.groupId, groupId), notInArray(groupMessage.status, ["deleted"])));
    if (!messages) return null;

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
    await tx.delete(groupJoinRequest).where(and(eq(groupJoinRequest.groupId, groupId), eq(groupJoinRequest.status, "pending")));
    await tx.delete(groupInvite).where(and(eq(groupInvite.groupId, groupId), eq(groupInvite.status, "pending")));
    // Sin mensajes no tiene "último mensaje": al volver no aparece como sin leer
    await tx.update(group).set({ lastMessageAt: null }).where(eq(group.id, groupId));
    return { gone, kept: evidence.length };
  });
  if (!done) return null;

  // Quien lo tiene abierto pasa a ver el agradecimiento, y desaparece de Grupos
  emitToGroupRoom(groupId, "group:gone", { groupId });
  for (const { photo, audio } of done.gone) {
    if (photo) await deleteImageUnlessEvidence(photo);
    if (audio) await deleteImageUnlessEvidence(audio);
  }
  return { messages: done.gone.length, kept: done.kept };
}
