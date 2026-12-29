import { INVITE_SEARCH_MIN, NEARBY_PAGE_SIZE } from "@mortero/shared/nearby";
import { inArray, sql } from "drizzle-orm";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db, schema } from "./db/index.js";
import { boundingBox, CURRENT_LOCATION, distanceFilterKm, distanceLabel, visibleKm } from "./geo.js";
import { ageFrom, firstPublicPhotos, thumbUrl } from "./lib.js";
import { autoHiddenUsers } from "./moderation.js";
import { parseNearbyFilters, profileFilterConds } from "./routes/nearby.js";
import { isOnline, onlineUsers } from "./shared.js";

/**
 * Gente para invitar a un grupo (dueño y moderadores): de la más cercana a la más lejana, con búsqueda por nombre y
 * filtros (distancia, edad, en línea, con foto, "ya chateamos" y favoritos).
 *
 * - Quien está en incógnito no aparece nunca, tampoco si se busca su nombre.
 * - Quien apagó las invitaciones a grupos, tampoco.
 * - Buscar por nombre pide INVITE_SEARCH_MIN letras: con menos se podría listar a toda la gente letra por letra.
 * - La distancia se filtra por los mismos tramos que se muestran, como en Gente: nunca por el número exacto.
 * - La base filtra, ordena y devuelve solo la página que se muestra.
 */
const MAX_OFFSET = 5000;

const ownFilters = z.object({
  q: z.string().trim().max(40).default(""),
  chatted: z.enum(["1"]).optional(),
  // Por defecto no se muestra a quien ya está en el grupo
  showMembers: z.enum(["1"]).optional(),
  offset: z.coerce.number().int().min(0).max(MAX_OFFSET).default(0),
});

export function parseInviteFilters(query: Record<string, string>) {
  const own = ownFilters.parse(query);
  if (own.q && [...own.q].length < INVITE_SEARCH_MIN) {
    throw new HTTPException(400, { message: `Escribí al menos ${INVITE_SEARCH_MIN} letras para buscar.` });
  }
  // Las que comparte con Gente se leen igual; las demás de Gente no valen acá
  const shared = Object.fromEntries(["ageMin", "ageMax", "maxKm", "online", "withPhoto", "favorites"]
    .flatMap((k) => query[k] == null ? [] : [[k, query[k]]]));
  return { ...own, profile: parseNearbyFilters(shared) };
}

type Me = { userId: string; cellLat: number | null; cellLng: number | null; showDistance: boolean };
type Row = { user_id: string; cell_lat: number | null; cell_lng: number | null; show_distance: boolean; total: number };

export async function inviteCandidates(me: Me, groupId: string, f: ReturnType<typeof parseInviteFilters>) {
  const hasLocation = me.cellLat != null && me.cellLng != null;
  const { maxKm, online } = f.profile;
  const hidden = [...await autoHiddenUsers()];
  const textArray = (ids: string[]) => sql`${`{${ids.map((id) => JSON.stringify(id)).join(",")}}`}::text[]`;

  const conds = [
    sql`p.user_id <> ${me.userId}`,
    sql`p.incognito = false`,
    sql`p.group_invites = true`,
    sql`p.suspended_at is null`,
    sql`not exists (select 1 from block b where b.blocker_id = ${me.userId} and b.blocked_id = p.user_id)`,
    sql`not exists (select 1 from block b where b.blocker_id = p.user_id and b.blocked_id = ${me.userId})`,
    ...profileFilterConds(me.userId, f.profile),
  ];
  if (hidden.length) conds.push(sql`p.user_id <> all(${textArray(hidden)})`);
  if (f.q) conds.push(sql`p.display_name ilike ${`%${f.q.replace(/[%_\\]/g, "\\$&")}%`}`);
  if (online) conds.push(sql`p.user_id = any(${textArray(onlineUsers())})`);
  if (!f.showMembers) conds.push(sql`not exists (select 1 from group_member gm where gm.group_id = ${groupId} and gm.user_id = p.user_id)`);
  if (f.chatted) {
    conds.push(sql`p.user_id in (
      select cv.user_b from conversation cv where cv.user_a = ${me.userId}
      union all select cv.user_a from conversation cv where cv.user_b = ${me.userId})`);
  }

  // La misma cuenta que distanceKm (ver geo.ts), entre celdas. Es null si alguna de las dos personas escondió la
  // distancia, no tiene ubicación o la tiene vieja (ver hasStaleLocation en geo.ts): tampoco se usa para ordenar ni
  // para filtrar.
  const km = hasLocation && me.showDistance
    ? sql`case when p.show_distance and ${CURRENT_LOCATION} then 2 * 6371 * asin(least(1, sqrt(
        power(sin(radians(p.cell_lat - ${me.cellLat}::float8) / 2), 2)
        + cos(radians(${me.cellLat}::float8)) * cos(radians(p.cell_lat)) * power(sin(radians(p.cell_lng - ${me.cellLng}::float8) / 2), 2)))) end`
    : sql`null::float8`;
  if (maxKm != null) {
    const limitKm = distanceFilterKm(maxKm);
    if (hasLocation && me.showDistance) {
      const box = boundingBox(me.cellLat!, me.cellLng!, limitKm);
      conds.push(sql`p.cell_lat between ${box.minLat} and ${box.maxLat}`, sql`p.cell_lng between ${box.minLng} and ${box.maxLng}`);
    }
    conds.push(sql`${km} < ${limitKm}`);
  }

  const result = await db.execute(sql`
    select p.user_id, case when ${CURRENT_LOCATION} then p.cell_lat end as cell_lat,
      case when ${CURRENT_LOCATION} then p.cell_lng end as cell_lng, p.show_distance, count(*) over ()::int as total
    from profile p
    where ${sql.join(conds, sql` and `)}
    order by ${km} asc nulls last, p.last_seen_at desc, p.user_id
    limit ${NEARBY_PAGE_SIZE} offset ${f.offset}`);
  const rows = (result as unknown as { rows: Row[] }).rows;
  const ids = rows.map((r) => r.user_id);
  const [details, photos] = await Promise.all([
    ids.length
      ? db.select({ userId: schema.profile.userId, displayName: schema.profile.displayName, birthdate: schema.profile.birthdate, showAge: schema.profile.showAge })
          .from(schema.profile).where(inArray(schema.profile.userId, ids))
      : [],
    firstPublicPhotos(ids),
  ]);
  const byId = new Map(details.map((d) => [d.userId, d]));
  const total = rows[0]?.total ?? f.offset;
  const end = f.offset + rows.length;

  return {
    hasLocation,
    total,
    hasMore: end < total && end <= MAX_OFFSET,
    people: rows.flatMap((r) => {
      const d = byId.get(r.user_id);
      if (!d) return []; // borró la cuenta entre los dos pasos
      const distance = visibleKm(me, { cellLat: r.cell_lat, cellLng: r.cell_lng, showDistance: r.show_distance });
      return [{
        id: d.userId,
        name: d.displayName,
        age: d.showAge ? ageFrom(d.birthdate) : null,
        photo: thumbUrl(photos.get(d.userId)?.key),
        online: isOnline(d.userId),
        distance: distance != null ? distanceLabel(distance) : null,
      }];
    }),
  };
}
