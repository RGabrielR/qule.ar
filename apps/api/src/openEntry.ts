// Ingreso directo: quien pide entrar a un grupo entra en el momento, sin que nadie acepte la solicitud. Pasa en:
// - los grupos abiertos, que elige así su dueño al crearlos o editarlos (group.open_to_all);
// - "Nadie brinda solo" (discusión 471), solo en las noches fuertes de las fiestas.
// En el resto, alguien acepta la solicitud.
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

/** ¿Es una de las noches de ingreso directo a "Nadie brinda solo"? Solo ahí quien lo administra ve el botón para cortarlo. */
export const hasOpenEntry = (groupId: string, now = new Date()) => groupId === nochebuenaGroupId() && isOpenEntryDay(now);

type EntryGroup = Pick<typeof group.$inferSelect, "id" | "isGeneral" | "openToAll" | "directEntryPaused">;

/** ¿El dueño puede elegir si el grupo es abierto? En el general ya está todo el mundo, y "Nadie brinda solo" va por fechas. */
export const canBeOpenToAll = (g: Pick<EntryGroup, "id" | "isGeneral">) => !g.isGeneral && g.id !== nochebuenaGroupId();

/** ¿La puerta del grupo está abierta ahora? Falta ver si esta persona puede pasar (ver directEntryGroups). */
export const isDoorOpen = (g: EntryGroup, now = new Date()) =>
  canBeOpenToAll(g) ? g.openToAll : hasOpenEntry(g.id, now) && !g.directEntryPaused;

/**
 * De estos grupos, a cuáles puede entrar esta persona sin que nadie la acepte. Aunque la puerta esté abierta, pasa
 * siempre por solicitud:
 * - a quien alguna vez expulsaron o rechazaron en ese grupo, aunque ya haya pasado la espera para volver a pedir
 *   (si no, la expulsión de un grupo abierto no serviría de nada);
 * - a quien bloqueó alguien que administra el grupo. No cuenta el bloqueo de cualquier miembro: en un grupo grande
 *   dejaría a mucha gente afuera;
 * - a quien está oculto por precaución, con varios reportes urgentes sin revisar.
 */
export async function directEntryGroups(groups: EntryGroup[], userId: string, now = new Date()): Promise<Set<string>> {
  const ids = groups.filter((g) => isDoorOpen(g, now)).map((g) => g.id);
  if (!ids.length) return new Set();
  const [turnedAway, blocked, hidden] = await Promise.all([
    db.select({ groupId: groupJoinRequest.groupId }).from(groupJoinRequest).where(and(
      eq(groupJoinRequest.userId, userId),
      inArray(groupJoinRequest.groupId, ids),
      inArray(groupJoinRequest.status, ["rejected", "removed"]),
    )),
    db.select({ groupId: groupMember.groupId }).from(block)
      .innerJoin(groupMember, and(
        eq(groupMember.userId, block.blockerId),
        inArray(groupMember.groupId, ids),
        inArray(groupMember.role, ["owner", "moderator"]),
      ))
      .where(eq(block.blockedId, userId)),
    autoHiddenUsers(),
  ]);
  if (hidden.has(userId)) return new Set();
  const closed = new Set([...turnedAway, ...blocked].map((r) => r.groupId));
  return new Set(ids.filter((id) => !closed.has(id)));
}

/** Lo mismo que directEntryGroups, para un solo grupo. */
export async function canEnterDirectly(groupId: string, userId: string, now = new Date()): Promise<boolean> {
  const groups = await db.select().from(group).where(eq(group.id, groupId));
  return (await directEntryGroups(groups, userId, now)).has(groupId);
}
