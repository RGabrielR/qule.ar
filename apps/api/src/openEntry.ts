// Ingreso directo a "Nadie brinda solo" (discusión 471): en las noches fuertes de las fiestas, quien pide entrar a ese
// grupo entra en el momento. El resto de los días, y para cualquier otro grupo, alguien acepta la solicitud.
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { autoHiddenUsers } from "./moderation.js";

const { block, group, groupJoinRequest, groupMember } = schema;

/** Días con ingreso directo, en hora de Argentina. Van con el año: en otras fiestas se vuelve a decidir. */
const OPEN_DAYS = ["2026-12-24", "2026-12-25", "2026-12-31", "2027-01-01"];

/** El grupo de Nochebuena compartida, o null si el servidor no lo tiene. */
export const nochebuenaGroupId = () => process.env.NOCHEBUENA_GROUP_ID?.trim() || null;

// en-CA da la fecha como AAAA-MM-DD
const argentinaDay = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });

export function isOpenEntryDay(now = new Date()) {
  return OPEN_DAYS.includes(argentinaDay.format(now));
}

/** ¿Hoy el grupo descansa? Todos los días que no son de ingreso directo (ver nochebuenaRest.ts). */
export const isResting = (groupId: string, now = new Date()) => groupId === nochebuenaGroupId() && !isOpenEntryDay(now);

/** El próximo día de ingreso directo (AAAA-MM-DD), o null si ya pasaron todos. */
export function nextOpenDay(now = new Date()): string | null {
  const today = argentinaDay.format(now);
  return OPEN_DAYS.find((day) => day > today) ?? null;
}

/** Lo que se le dice a quien quiere entrar o invitar mientras el grupo descansa. */
export function restingMessage(now = new Date()) {
  const next = nextOpenDay(now);
  if (!next) return "Nadie brinda solo terminó. ¡Gracias por participar!";
  const day = new Date(`${next}T12:00:00-03:00`).toLocaleDateString("es-AR", { day: "numeric", month: "long", timeZone: "America/Argentina/Buenos_Aires" });
  return `Nadie brinda solo descansa hasta el ${day}.`;
}

/** ¿Hoy este grupo tiene ingreso directo? Solo esos días quien lo administra ve el botón para cortarlo. */
export const hasOpenEntry = (groupId: string, now = new Date()) => groupId === nochebuenaGroupId() && isOpenEntryDay(now);

/**
 * ¿Esta persona puede entrar al grupo sin que nadie la acepte? Si quien administra cortó el ingreso directo, nadie.
 * Además, pasa siempre por solicitud:
 * - a quien alguna vez expulsaron o rechazaron en este grupo, aunque ya haya pasado la espera para volver a pedir
 *   (si no, alguien expulsado en Nochebuena entraría solo el 31);
 * - a quien bloqueó alguien que administra el grupo. No cuenta el bloqueo de cualquier miembro: en un grupo tan grande
 *   dejaría a mucha gente afuera;
 * - a quien está oculto por precaución, con varios reportes urgentes sin revisar.
 */
export async function canEnterDirectly(groupId: string, userId: string, now = new Date()): Promise<boolean> {
  if (!hasOpenEntry(groupId, now)) return false;
  const [open, turnedAway, blocked, hidden] = await Promise.all([
    db.select({ id: group.id }).from(group).where(and(eq(group.id, groupId), eq(group.directEntryPaused, false))),
    db.select({ id: groupJoinRequest.id }).from(groupJoinRequest).where(and(
      eq(groupJoinRequest.userId, userId),
      eq(groupJoinRequest.groupId, groupId),
      inArray(groupJoinRequest.status, ["rejected", "removed"]),
    )).limit(1),
    db.select({ id: block.blockerId }).from(block)
      .innerJoin(groupMember, and(
        eq(groupMember.userId, block.blockerId),
        eq(groupMember.groupId, groupId),
        inArray(groupMember.role, ["owner", "moderator"]),
      ))
      .where(eq(block.blockedId, userId)).limit(1),
    autoHiddenUsers(),
  ]);
  return open.length > 0 && !turnedAway.length && !blocked.length && !hidden.has(userId);
}
