// Desde cuándo ve los mensajes cada integrante de un grupo. Casi todo el mundo ve todo: a quien entra lo acepta o lo
// invita alguien del grupo. La excepción es un grupo cerrado que pasa a abierto (group.opened_at): lo que se habló antes
// se escribió pensando que quedaba entre quienes estaban, así que quien entra directo ve solo desde que se abrió.
//
// El corte se guarda en la membresía (group_member.history_from) al entrar, y no se calcula con la última apertura: si el
// grupo se cierra y se vuelve a abrir, quien ya estaba no pierde nada y quien entra después ve desde la nueva apertura.
//
// Todo lo que muestre algo de un mensaje de grupo tiene que pasar por acá (historial, citas, fotos, audios, encuestas,
// reacciones, menciones y reportes).
import { and, eq, gt, gte } from "drizzle-orm";
import { db, schema } from "./db/index.js";

const { group, groupMember, groupMessage } = schema;

type Member = Pick<typeof groupMember.$inferSelect, "historyFrom">;

/** Condición para las consultas de mensajes. Sin corte, nada (drizzle la ignora). */
export const visibleTo = (member: Member) =>
  member.historyFrom ? gte(groupMessage.scheduledAt, member.historyFrom) : undefined;

/** Lo mismo, para un mensaje que ya se leyó de la base. */
export const canSeeMessage = (member: Member, message: Pick<typeof groupMessage.$inferSelect, "scheduledAt">) =>
  !member.historyFrom || message.scheduledAt >= member.historyFrom;

/** Los cortes de una persona, por grupo. Solo aparecen los grupos en los que no ve todo. */
export async function historyCutsOf(userId: string): Promise<Map<string, Date>> {
  const rows = await db.select({ groupId: groupMember.groupId, from: groupMember.historyFrom }).from(groupMember)
    .where(and(eq(groupMember.userId, userId), gt(groupMember.historyFrom, new Date(0))));
  return new Map(rows.map((r) => [r.groupId, r.from!]));
}

/**
 * Quiénes están en el grupo pero no pueden ver este mensaje, para no mandarles su texto en una cita en vivo. Empieza por
 * la fila del grupo: si no se abrió después del mensaje (casi siempre), no recorre a sus integrantes.
 */
export async function membersWithoutAccess(messageId: string): Promise<string[]> {
  const rows = await db.select({ userId: groupMember.userId }).from(groupMessage)
    .innerJoin(group, and(eq(group.id, groupMessage.groupId), gt(group.openedAt, groupMessage.scheduledAt)))
    .innerJoin(groupMember, and(eq(groupMember.groupId, group.id), gt(groupMember.historyFrom, groupMessage.scheduledAt)))
    .where(eq(groupMessage.id, messageId));
  return rows.map((r) => r.userId);
}
