// Ingreso directo a "Nadie brinda solo" (discusión 471): en las noches fuertes de las fiestas, quien pide entrar a ese
// grupo entra en el momento. El resto de los días, y para cualquier otro grupo, alguien acepta la solicitud.
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { autoHiddenUsers } from "./moderation.js";

const { block, group, groupJoinRequest, groupMember } = schema;

/**
 * Cuándo hay ingreso directo, en hora de Argentina (que no cambia de hora en verano). Van con el año: en otras fiestas
 * se vuelve a decidir. Nochebuena y Navidad, enteras. Año Nuevo arranca el 31 a las 12, así nadie tiene que estar
 * pendiente del grupo desde temprano.
 *
 * `restAt` es cuándo se vacía y se oculta (ver nochebuenaRest.ts). Las últimas dos horas antes de eso, el chat avisa
 * arriba de todo que se va a vaciar (RestNotice, en la web), así nadie pierde un contacto sin enterarse.
 */
const OPENINGS = [
  { from: "2026-12-24T00:00:00-03:00", until: "2026-12-26T00:00:00-03:00", restAt: "2026-12-26T17:00:00-03:00" },
  { from: "2026-12-31T12:00:00-03:00", until: "2027-01-02T00:00:00-03:00", restAt: "2027-01-02T02:00:00-03:00" },
].map((o) => ({ from: Date.parse(o.from), until: Date.parse(o.until), restAt: Date.parse(o.restAt) }));

/** El grupo de Nochebuena compartida, o null si el servidor no lo tiene. */
export const nochebuenaGroupId = () => process.env.NOCHEBUENA_GROUP_ID?.trim() || null;

export function isOpenEntryDay(now = new Date()) {
  const t = now.getTime();
  return OPENINGS.some((o) => o.from <= t && t < o.until);
}

/** Cuándo se vacía el grupo, si ahora está abierto, o null si descansa. */
function nextRest(now: Date): number | null {
  const t = now.getTime();
  return OPENINGS.find((o) => o.from <= t && t < o.restAt)?.restAt ?? null;
}

/** ¿Ahora el grupo descansa? Desde que se vacía hasta la próxima noche no lo ve nadie, tampoco quien es parte. */
export const isResting = (groupId: string, now = new Date()) => groupId === nochebuenaGroupId() && nextRest(now) === null;

/** Cuándo se vacía y cuándo vuelve (fecha y hora ISO), para avisarlo en el chat. Null en cualquier otro grupo. */
export function closingOf(groupId: string, now = new Date()): { at: string; back: string | null } | null {
  const at = groupId === nochebuenaGroupId() ? nextRest(now) : null;
  return at === null ? null : { at: new Date(at).toISOString(), back: nextOpenDay(now) };
}

/** Cuándo vuelve el ingreso directo (fecha y hora ISO), o null si ya pasaron todas las fiestas. */
export function nextOpenDay(now = new Date()): string | null {
  const next = OPENINGS.find((o) => o.from > now.getTime());
  return next ? new Date(next.from).toISOString() : null;
}

/** "31 de diciembre a las 12", o solo el día si arranca a la medianoche. La web lo arma igual (GroupChat). */
export function formatComeback(iso: string) {
  const zone = { timeZone: "America/Argentina/Buenos_Aires" } as const;
  const date = new Date(iso);
  const day = date.toLocaleDateString("es-AR", { day: "numeric", month: "long", ...zone });
  const hour = Number(date.toLocaleString("en-US", { hour: "numeric", hourCycle: "h23", ...zone }));
  return hour ? `${day} a las ${hour}` : day;
}

/** Lo que se le dice a quien quiere entrar o invitar mientras el grupo descansa. */
export function restingMessage(now = new Date()) {
  const next = nextOpenDay(now);
  if (!next) return "Nadie brinda solo terminó. ¡Gracias por participar!";
  return `Nadie brinda solo descansa hasta el ${formatComeback(next)}.`;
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
