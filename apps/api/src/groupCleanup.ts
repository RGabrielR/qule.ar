// Limpieza de grupos que ya no usa nadie, para que no queden para siempre.
//
// - Sin integrantes: un grupo que queda vacío (por ejemplo, porque se borraron las cuentas de quienes estaban) se
//   cierra en la siguiente pasada, igual que cuando se va la última persona a mano (ver leave): si no queda nadie, no
//   hay a quién perjudicar. Solo se respeta EMPTY_GRACE_MS desde que se creó, porque al crearlo el grupo existe un
//   instante antes de que entre su dueño.
// - Con una sola persona: si pasan ALONE_GROUP_DAYS sin mensajes y nadie más se suma, se cierra. Antes se le avisa a esa
//   persona, y siempre tiene al menos ALONE_WARNING_DAYS desde el aviso (también los grupos que ya estaban así cuando se
//   sumó esta regla). Un pedido para entrar de los últimos días cuenta como que alguien se quiere sumar.
// - Sin mensajes: un grupo en el que nadie escribe hace INACTIVE_GROUP_DAYS se cierra. INACTIVE_WARNING_DAYS antes se
//   le avisa a quien lo administra, así puede escribir y mantenerlo.
// - El general nunca se toca, y los que moderación ya dio de baja siguen su propio plazo (purgeRemovedGroups).
// - Se cierra igual que cuando lo cierra su dueño (closeGroup): si el grupo es prueba de un reporte, se da de baja y
//   queda guardado para moderación; si no, se borra con sus mensajes, fotos y audios.
import { and, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { pushTo } from "./push.js";
import { closeGroup } from "./routes/groups.js";
import { hit } from "./shared.js";

const { group, groupJoinRequest, groupMember } = schema;
const DAY = 86_400_000;

/** Margen para un grupo recién creado: entre que se crea y entra su dueño hay un instante sin integrantes. */
export const EMPTY_GRACE_MS = 3_600_000;
export const ALONE_GROUP_DAYS = 14;
export const ALONE_WARNING_DAYS = 2;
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
  return closed + await sweepAloneGroups(now);
}

/** Grupos con una sola persona, callados y sin pedidos nuevos para entrar. */
async function sweepAloneGroups(now: Date) {
  const quietBefore = new Date(now.getTime() - ALONE_GROUP_DAYS * DAY);
  const warnBefore = new Date(now.getTime() - (ALONE_GROUP_DAYS - ALONE_WARNING_DAYS) * DAY);
  const warnedBefore = new Date(now.getTime() - ALONE_WARNING_DAYS * DAY);
  const alone = and(
    eq(group.isGeneral, false), isNull(group.removedAt), sql`${memberCount} = 1`, sql`${quietSince} < ${warnBefore}`,
    sql`not exists (select 1 from ${groupJoinRequest} r where r.group_id = ${group.id} and r.status = 'pending' and r.created_at > ${quietBefore})`,
  );
  // Entró alguien, hubo mensajes o pidieron entrar después del aviso: la cuenta empieza de nuevo
  await db.update(group).set({ aloneWarnedAt: null }).where(and(isNotNull(group.aloneWarnedAt), sql`not (${alone})`));

  const groups = await db.select({ id: group.id, warnedAt: group.aloneWarnedAt, quietSince }).from(group).where(alone);
  let closed = 0;
  for (const g of groups) {
    if (!g.warnedAt) {
      await db.update(group).set({ aloneWarnedAt: now }).where(eq(group.id, g.id));
      await warnAlone(g.id);
    } else if (g.warnedAt <= warnedBefore && new Date(g.quietSince) < quietBefore) {
      // De nuevo, justo antes de cerrarlo: alguien pudo entrar mientras se recorría la lista
      const [still] = await db.select({ id: group.id }).from(group).where(and(eq(group.id, g.id), alone));
      if (!still) continue;
      await closeGroup(g.id, `Se cerró solo: ${ALONE_GROUP_DAYS} días con una sola persona`);
      closed++;
    }
  }
  return closed;
}

async function warnAlone(groupId: string) {
  const members = await db.select({ userId: groupMember.userId }).from(groupMember).where(eq(groupMember.groupId, groupId));
  for (const { userId } of members) {
    // Sin el nombre del grupo: el aviso se ve en la pantalla bloqueada
    pushTo(userId, {
      title: "Un grupo tuyo se va a cerrar",
      body: `Quedaste como la única persona. Si en ${ALONE_WARNING_DAYS} días no se suma nadie ni hay mensajes, se cierra solo.`,
      url: `/grupos/${groupId}`, tag: `solo-${groupId}`, kind: "grupos",
    }).catch(() => {});
  }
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
