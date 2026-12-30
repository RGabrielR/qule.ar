// Limpieza de grupos que ya no usa nadie, para que no queden para siempre.
//
// - Sin integrantes: un grupo que queda vacío (por ejemplo, porque se borraron las cuentas de quienes estaban) se
//   cierra en la siguiente pasada, igual que cuando se va la última persona a mano (ver leave): si no queda nadie, no
//   hay a quién perjudicar. Solo se respeta EMPTY_GRACE_MS desde que se creó, porque al crearlo el grupo existe un
//   instante antes de que entre su dueño.
// - Sin mensajes: un grupo en el que nadie escribe hace INACTIVE_GROUP_DAYS se cierra. INACTIVE_WARNING_DAYS antes se
//   le avisa a quien lo administra, así puede escribir y mantenerlo.
// - El general nunca se toca, y los que moderación ya dio de baja siguen su propio plazo (purgeRemovedGroups).
// - Se cierra igual que cuando lo cierra su dueño (closeGroup): si el grupo es prueba de un reporte, se da de baja y
//   queda guardado para moderación; si no, se borra con sus mensajes, fotos y audios.
import { and, eq, inArray, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { pushTo } from "./push.js";
import { closeGroup } from "./routes/groups.js";
import { hit } from "./shared.js";

const { group, groupMember } = schema;
const DAY = 86_400_000;

/** Margen para un grupo recién creado: entre que se crea y entra su dueño hay un instante sin integrantes. */
export const EMPTY_GRACE_MS = 3_600_000;
export const INACTIVE_GROUP_DAYS = 90;
export const INACTIVE_WARNING_DAYS = 7;

/** Desde cuándo nadie escribe: el último mensaje o, si nunca hubo, la creación del grupo. */
const quietSince = sql<Date>`coalesce(${group.lastMessageAt}, ${group.createdAt})`;
const memberCount = sql<number>`(select count(*)::int from ${groupMember} gm where gm.group_id = ${group.id})`;

export async function sweepGroups(now = new Date()) {
  const emptyBefore = new Date(now.getTime() - EMPTY_GRACE_MS);
  const inactiveBefore = new Date(now.getTime() - INACTIVE_GROUP_DAYS * DAY);
  const warnBefore = new Date(inactiveBefore.getTime() + INACTIVE_WARNING_DAYS * DAY);

  const candidates = await db.select({ id: group.id, members: memberCount, createdAt: group.createdAt, quietSince })
    .from(group)
    .where(and(eq(group.isGeneral, false), isNull(group.removedAt), or(sql`${quietSince} < ${warnBefore}`, sql`${memberCount} = 0`)));

  let closed = 0;
  for (const g of candidates) {
    const quiet = new Date(g.quietSince);
    if (g.members === 0 && g.createdAt < emptyBefore) {
      await closeGroup(g.id, "Se cerró solo: quedó sin integrantes");
      closed++;
    } else if (g.members > 0 && quiet < inactiveBefore) {
      await closeGroup(g.id, `Se cerró solo: nadie escribió en ${INACTIVE_GROUP_DAYS} días`);
      closed++;
    } else if (g.members > 0 && quiet < warnBefore) {
      await warnAdmins(g.id);
    }
  }
  return closed;
}

/** Una sola vez por período: a quien administra el grupo, que se va a cerrar si nadie escribe. */
async function warnAdmins(groupId: string) {
  if (!(await hit(`grupo-inactivo:${groupId}`, 1, (INACTIVE_WARNING_DAYS + 1) * DAY))) return;
  const admins = await db.select({ userId: groupMember.userId }).from(groupMember)
    .where(and(eq(groupMember.groupId, groupId), inArray(groupMember.role, ["owner", "moderator"])));
  for (const { userId } of admins) {
    // Sin el nombre del grupo: el aviso se ve en la pantalla bloqueada
    pushTo(userId, {
      title: "Un grupo tuyo se va a cerrar",
      body: `Nadie escribe hace tiempo. Si nadie escribe en ${INACTIVE_WARNING_DAYS} días, se cierra solo.`,
      url: `/grupos/${groupId}`, tag: `inactivo-${groupId}`, kind: "grupos",
    }).catch(() => {});
  }
}
