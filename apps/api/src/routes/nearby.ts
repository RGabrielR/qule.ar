import { ZODIAC_SIGNS } from "@mortero/shared/zodiac";
import { eq, inArray, sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { DISTANCE_STEPS, INACTIVE_DAYS, NEARBY_PAGE_SIZE } from "@mortero/shared/nearby";
import { db, schema } from "../db/index.js";
import { HAS_PLACE } from "../db/schema.js";
import { boundingBox, CURRENT_LOCATION, distanceFilterKm, distanceLabel, snapToCell, STALE_LOCATION_HOURS, visibleKm } from "../geo.js";
import { ageFrom, blurFor, firstPublicPhotos, imageUrl, thumbUrl, requireProfile, requireUser, type AppEnv } from "../lib.js";
import { autoHiddenUsers } from "../moderation.js";
import { isOnline } from "../realtime.js";
import { hit } from "../shared.js";
import { unlistedUsers } from "../verification.js";
import { limit } from "../ratelimit.js";
import { activeParaYa } from "../paraYa.js";

const { profile } = schema;

const MAX_OFFSET = 2000;
/**
 * Cuántas personas trae Postgres para ordenar en memoria. Con ubicación son las más cercanas (ver nearbyPage);
 * se puede cambiar por entorno solo para probarlo con pocos perfiles.
 */
const CANDIDATES = Number(process.env.NEARBY_CANDIDATES) || 3000;
/** Cuánto tiempo después de cerrar la app se te sigue mostrando como "hace un rato". */
const RECENT_MS = 15 * 60_000;
/** Cuántos días se ve una cuenta en la pestaña Nuevos de Gente. */
export const NEW_DAYS = 7;

export const nearbyRoutes = new Hono<AppEnv>();
nearbyRoutes.use("/nearby", requireUser, requireProfile);
nearbyRoutes.use("/me/location", requireUser, requireProfile);
nearbyRoutes.use("/me/privacy", requireUser, requireProfile);

/**
 * Cuántas veces por hora se puede cambiar de zona. Alguien que se mueve de verdad cambia pocas veces; quien
 * intenta triangular a otra persona necesita moverse muchas. Pasado el límite se ignora en silencio.
 */
const MAX_CELL_CHANGES_PER_HOUR = 20;

/**
 * Guarda la ubicación redondeada a la celda. La posición exacta no se guarda ni se loguea.
 * `auto`: la manda la app sola para mantenerla al día. Si la persona borró su ubicación, se ignora:
 * volver a aparecer en la grilla siempre lo decide ella, tocando "Compartir".
 * Devuelve `changed`: si cambió de celda, para que la web sepa si vale la pena volver a pedir la grilla. Pasado el
 * límite también dice que sí, así no se nota que se ignoró.
 */
nearbyRoutes.put("/me/location", async (c) => {
  const u = c.get("user");
  const r = z
    .object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), auto: z.boolean().optional() })
    .safeParse(await c.req.json());
  if (!r.success) throw new HTTPException(400, { message: "Ubicación inválida" });
  const me = c.get("profile")!;
  if (r.data.auto && (me.cellLat == null || me.cellLng == null)) return c.json({ ok: true, changed: false });
  const cell = snapToCell(r.data.lat, r.data.lng);
  const changed = me.cellLat !== cell.lat || me.cellLng !== cell.lng;
  if (changed && !(await hit(`cell:${u.id}`, MAX_CELL_CHANGES_PER_HOUR, 3_600_000))) return c.json({ ok: true, changed });
  await db
    .update(profile)
    .set({ cellLat: cell.lat, cellLng: cell.lng, locationUpdatedAt: new Date() })
    .where(eq(profile.userId, u.id));
  return c.json({ ok: true, changed });
});

/** Borra la ubicación: dejás de aparecer en la grilla. */
nearbyRoutes.delete("/me/location", async (c) => {
  const u = c.get("user");
  await db.update(profile).set({ cellLat: null, cellLng: null, locationUpdatedAt: null }).where(eq(profile.userId, u.id));
  return c.json({ ok: true });
});

nearbyRoutes.put("/me/privacy", async (c) => {
  const u = c.get("user");
  const data = z.object({
    showDistance: z.boolean().optional(), incognito: z.boolean().optional(), showAge: z.boolean().optional(),
    // Tapar las fotos explícitas de los demás (ver src/explicit/)
    hideExplicit: z.boolean().optional(),
    groupInvites: z.boolean().optional(),
    // Mostrar en el perfil los grupos de los que es dueño (ver src/ownedGroups.ts)
    showGroups: z.boolean().optional(),
  }).parse(await c.req.json());
  await db.update(profile).set(data).where(eq(profile.userId, u.id));
  return c.json({ ok: true });
});

// Los filtros quedan guardados en el celu (localStorage) y las casillas de números son libres: un valor raro
// no tiene que dejar a nadie trabado con un error cada vez que abre Gente. Se acomodan en vez de rechazarse:
// números al rango, mínimo y máximo dados vuelta si vienen al revés, y listas recortadas. Lo que no es un
// número sí da 400. Todo va igual como parámetro al SQL.
const MAX_OPTIONS = 20;
const MAX_OPTION_LENGTH = 60;
const list = z
  .string()
  .optional()
  .transform((s) => (s ? s.slice(0, MAX_OPTIONS * (MAX_OPTION_LENGTH + 1)).split(",").map((x) => x.trim())
    .filter((x) => x && x.length <= MAX_OPTION_LENGTH).slice(0, MAX_OPTIONS) : []));
/** Entero dentro de [min, max]; vacío es "sin filtro". */
const range = (min: number, max: number) => z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z.coerce.number().finite().transform((n) => Math.min(max, Math.max(min, Math.round(n)))).optional(),
);
// Los mismos topes que las casillas de la pantalla de filtros
const age = range(18, 99);
const height = range(120, 230);
const weight = range(35, 250);
const zodiacSign = z.enum(ZODIAC_SIGNS);
/**
 * Distancia máxima en km: se lleva a la parada de la barrita que la contiene (3 → 5). Más allá de la última, o
 * vacía, es "sin límite".
 */
const maxKm = z.preprocess(
  (v) => (v === "" || v == null ? undefined : v),
  z.coerce.number().finite().transform((n) => DISTANCE_STEPS.find((s) => n <= s)).optional(),
);
/** Si el mínimo quedó más grande que el máximo, se dan vuelta. */
function ordered<T extends Record<string, unknown>>(f: T, lo: keyof T, hi: keyof T) {
  const a = f[lo] as number | undefined;
  const b = f[hi] as number | undefined;
  return a != null && b != null && a > b ? { ...f, [lo]: b, [hi]: a } : f;
}

const filtersSchema = z.object({
  ageMin: age, ageMax: age,
  heightMin: height, heightMax: height,
  weightMin: weight, weightMax: weight,
  bodyType: list, position: list, tribes: list, lookingFor: list, kinks: list, relationship: list,
  zodiacSign: list.transform((values) => values.filter((value) => zodiacSign.safeParse(value).success)),
  // "si", "no" o los dos; quien no lo dijo solo aparece sin este filtro
  hasPlace: list.transform((xs) => xs.filter((x): x is (typeof HAS_PLACE)[number] => (HAS_PLACE as readonly string[]).includes(x))),
  // Solo en Gente (Mensajes no lo usa) y solo si se ven las distancias de los dos lados: ver nearbyPage
  maxKm,
  online: z.enum(["1"]).optional(),
  withPhoto: z.enum(["1"]).optional(),
  favorites: z.enum(["1"]).optional(),
  // Pestaña Nuevos: cuentas de los últimos NEW_DAYS días con foto de perfil. No es un filtro de perfil (no va a Mensajes).
  nuevos: z.enum(["1"]).optional(),
  // Pestaña Para ya: quienes lo tienen activo ahora (ver paraYa.ts)
  paraya: z.enum(["1"]).optional(),
  // Solo en Para ya: de más cerca a más lejos, o primero quien avisó hace menos
  orden: z.enum(["cerca", "recientes"]).optional().catch(undefined),
  offset: z.coerce.number().int().min(0).max(MAX_OFFSET).default(0),
  limit: z.coerce.number().int().min(1).max(NEARBY_PAGE_SIZE).default(NEARBY_PAGE_SIZE),
}).transform((f) => ordered(ordered(ordered(f, "ageMin", "ageMax"), "heightMin", "heightMax"), "weightMin", "weightMax"));

export type NearbyFilters = z.infer<typeof filtersSchema>;

/** Fecha de nacimiento límite para tener al menos `years` años hoy (misma cuenta que ageFrom). */
function bornOnOrBefore(years: number, now = new Date()): string {
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${String(now.getFullYear() - years).padStart(4, "0")}-${mm}-${dd}`;
}

/**
 * Condiciones de los filtros de perfil sobre `profile p` (todo menos "en línea", que se mira en memoria).
 * Las usan Gente y el filtro de Mensajes (ver routes/social.ts).
 */
export function profileFilterConds(meId: string, f: NearbyFilters) {
  const conds: SQL[] = [];
  // Con un filtro de edad no aparece quien eligió no mostrarla (también en Mensajes, que usa estos filtros)
  if (f.ageMin != null || f.ageMax != null) conds.push(sql`p.show_age = true`);
  // Las fechas van como texto AAAA-MM-DD, igual que se guardan
  if (f.ageMin != null) conds.push(sql`p.birthdate <= ${bornOnOrBefore(f.ageMin)}::date`);
  if (f.ageMax != null) conds.push(sql`p.birthdate > ${bornOnOrBefore(f.ageMax + 1)}::date`);
  if (f.heightMin != null) conds.push(sql`p.height_cm >= ${f.heightMin}`);
  if (f.heightMax != null) conds.push(sql`p.height_cm <= ${f.heightMax}`);
  if (f.weightMin != null) conds.push(sql`p.weight_kg >= ${f.weightMin}`);
  if (f.weightMax != null) conds.push(sql`p.weight_kg <= ${f.weightMax}`);
  const textArray = (xs: string[]) => sql`array[${sql.join(xs.map((x) => sql`${x}`), sql`, `)}]::text[]`;
  if (f.bodyType.length) conds.push(sql`p.body_type = any(${textArray(f.bodyType)})`);
  if (f.position.length) conds.push(sql`p.position = any(${textArray(f.position)})`);
  if (f.relationship.length) conds.push(sql`p.relationship = any(${textArray(f.relationship)})`);
  if (f.zodiacSign.length) conds.push(sql`p.zodiac_sign = any(${textArray(f.zodiacSign)})`);
  if (f.hasPlace.length) conds.push(sql`p.has_place = any(${textArray(f.hasPlace)})`);
  if (f.tribes.length) conds.push(sql`jsonb_exists_any(p.tribes, ${textArray(f.tribes)})`);
  if (f.lookingFor.length) conds.push(sql`jsonb_exists_any(p.looking_for, ${textArray(f.lookingFor)})`);
  if (f.kinks.length) conds.push(sql`jsonb_exists_any(p.kinks, ${textArray(f.kinks)})`);
  if (f.favorites) conds.push(sql`exists (select 1 from favorite fv where fv.user_id = ${meId} and fv.favorite_id = p.user_id)`);
  if (f.withPhoto) conds.push(sql`exists (select 1 from photo ph where ph.user_id = p.user_id and ph.is_private = false)`);
  return conds;
}

/**
 * Filtros de Mensajes: de las personas con las que `meId` tiene chat, las que cumplen los filtros de perfil.
 * `null` si no hay ninguno de esos filtros (se ve todo).
 */
export async function chatPeopleMatching(meId: string, f: NearbyFilters): Promise<string[] | null> {
  const conds = profileFilterConds(meId, f);
  if (!conds.length) return null;
  const result = await db.execute(sql`
    select p.user_id from profile p
    where p.user_id in (
      select case when cv.user_a = ${meId} then cv.user_b else cv.user_a end
      from conversation cv where cv.user_a = ${meId} or cv.user_b = ${meId}
    ) and ${sql.join(conds, sql` and `)}`);
  return (result as unknown as { rows: { user_id: string }[] }).rows.map((r) => r.user_id);
}

type Candidate = { user_id: string; cell_lat: number | null; cell_lng: number | null; show_distance: boolean; seen: number; posted?: number };

/**
 * Grilla de gente cerca, de la más cercana a la más lejana.
 *
 * Es el pedido más usado de la app, así que se hace en dos pasos para no cargar perfiles enteros de más:
 * 1. Postgres aplica todos los filtros y devuelve solo lo necesario para ordenar (id, celda y última vez visto).
 * 2. Se ordena acá (en línea vive en memoria) y se buscan nombre, edad y foto solo de la página que se muestra.
 */
nearbyRoutes.get("/nearby", async (c) => {
  await limit(c.get("user").id, "nearby");
  return c.json(await nearbyPage(c.get("profile")!, filtersSchema.parse(c.req.query())));
});

type Me = { userId: string; cellLat: number | null; cellLng: number | null; showDistance: boolean; hideExplicit?: boolean; locationUpdatedAt?: Date | null };

/** Una página de la grilla para `me`. Separada de la ruta para poder probarla sin sesión (ver nearby.test.ts). */
export async function nearbyPage(me: Me, f: NearbyFilters) {
  const u = { id: me.userId };
  // Mostramos a todes, sin límite de distancia: al principio somos pocas personas y la idea es que se encuentren.
  // Con ubicación, se ordena de más cerca a más lejos; sin ubicación, por quién está en línea.
  const meHasLoc = me.cellLat != null && me.cellLng != null;

  const conds = [
    sql`p.user_id <> ${u.id}`,
    sql`p.incognito = false`, // en incógnito no se aparece en la grilla
    sql`p.suspended_at is null`,
    // Bloqueos en los dos sentidos, en dos condiciones: con un "o" adentro, Postgres comparaba cada perfil contra
    // cada bloqueo; separadas, usa un hash por lado (de 75 a 50 ms con 20.000 perfiles)
    sql`not exists (select 1 from block b where b.blocker_id = ${u.id} and b.blocked_id = p.user_id)`,
    sql`not exists (select 1 from block b where b.blocker_id = p.user_id and b.blocked_id = ${u.id})`,
  ];
  // Quien no entra hace mucho no contesta, y ordenar esos perfiles es trabajo de más para la base. En Favoritos se
  // ve igual: a esa persona la eligieron.
  if (!f.favorites) conds.push(sql`p.last_seen_at > ${new Date(Date.now() - INACTIVE_DAYS * 86_400_000).toISOString()}::timestamptz`);
  // En Para ya, "con foto" se mira más abajo: también valen las que subió ahí
  conds.push(...profileFilterConds(u.id, f.paraya ? { ...f, withPhoto: undefined } : f));
  if (f.nuevos) {
    conds.push(sql`p.created_at > ${new Date(Date.now() - NEW_DAYS * 86_400_000).toISOString()}::timestamptz`);
    // Recién aparece cuando sube una foto al perfil: así no se llena de cuentas vacías
    conds.push(sql`exists (select 1 from photo ph where ph.user_id = p.user_id and ph.is_private = false)`);
  }

  if (f.paraya) {
    conds.push(sql`p.user_id in (select py.user_id from para_ya py where py.expires_at > now())`);
    if (f.withPhoto) {
      conds.push(sql`(exists (select 1 from photo ph where ph.user_id = p.user_id and ph.is_private = false)
        or exists (select 1 from para_ya_photo pp where pp.user_id = p.user_id))`);
    }
  }
  const byNewest = Boolean(f.paraya) && f.orden === "recientes";

  // Filtro de distancia. Sale de la distancia que se ve (visibleKm), así que solo vale si mostrás la tuya y tenés
  // ubicación; si no, se ignora, igual que en la pantalla, que lo apaga. Con el filtro puesto quedan afuera todas
  // las personas sin distancia visible (la escondieron o no tienen ubicación), con cualquier valor de la barrita:
  // si aparecieran o desaparecieran al moverla, se podría deducir a qué distancia están. Es lo mismo que pasa con
  // la edad escondida y el filtro de edad.
  // En SQL va una caja alrededor de mi celda: Postgres usa el índice de celdas y trae solo lo cercano, así el
  // filtro achica el trabajo en vez de sumarlo. La distancia exacta entre celdas se mira después, en memoria.
  const limitKm = f.maxKm != null && meHasLoc && me.showDistance ? distanceFilterKm(f.maxKm) : null;
  if (limitKm != null) {
    const box = boundingBox(me.cellLat!, me.cellLng!, limitKm);
    conds.push(
      sql`p.show_distance = true`,
      CURRENT_LOCATION,
      sql`p.cell_lat between ${box.minLat} and ${box.maxLat}`,
      sql`p.cell_lng between ${box.minLng} and ${box.maxLng}`,
    );
  }

  // Quien tiene la ubicación vieja (ver hasStaleLocation en geo.ts) cuenta como sin ubicación: en la caja del filtro,
  // en este orden y en las celdas que se traen.
  // Con ubicación, Postgres trae las más cercanas y no las que entraron más recientemente: si no, con muchas cuentas,
  // alguien a 2 km que no entra hace unos días quedaba afuera, y aparecía recién al achicar la lista con un filtro
  // (issue #404). Es una cuenta aproximada (plana, por celda) que solo elige quiénes entran; el orden exacto se hace
  // en memoria. Quien no muestra su distancia va al final, igual que abajo.
  const proximity = meHasLoc && me.showDistance
    ? sql`(case when p.show_distance and p.cell_lat is not null and p.cell_lng is not null and ${CURRENT_LOCATION}
        then power(p.cell_lat - ${me.cellLat}, 2) + power((p.cell_lng - ${me.cellLng}) * ${Math.cos((me.cellLat! * Math.PI) / 180)}, 2)
        end) asc nulls last,`
    : sql``;

  // Sin pasar por el ORM: son miles de filas chicas y convertirlas una por una era lo que más tiempo llevaba
  const [hidden, unlisted, favorites, result] = await Promise.all([
    // Ocultos por precaución: varios reportes urgentes sin revisar (ver moderation.ts)
    autoHiddenUsers(),
    // Cuentas nuevas que todavía no confirmaron el mail (ver verification.ts)
    unlistedUsers(),
    db.select({ id: schema.favorite.favoriteId }).from(schema.favorite).where(eq(schema.favorite.userId, u.id)),
    db.execute(sql`
      select p.user_id, case when ${CURRENT_LOCATION} then p.cell_lat end as cell_lat,
        case when ${CURRENT_LOCATION} then p.cell_lng end as cell_lng, p.show_distance, (extract(epoch from p.last_seen_at) * 1000)::float8 as seen
        ${byNewest ? sql`, (select (extract(epoch from py.started_at) * 1000)::float8 from para_ya py where py.user_id = p.user_id) as posted` : sql``}
      from profile p
      where ${sql.join(conds, sql` and `)}
      order by ${proximity} p.last_seen_at desc
      limit ${CANDIDATES}`),
  ]);
  const rows = (result as unknown as { rows: Candidate[] }).rows;
  const favs = new Set(favorites.map((r) => r.id));
  const now = Date.now();

  const candidates = rows
    .filter((p) => !hidden.has(p.user_id) && !unlisted.has(p.user_id))
    .map((p) => {
      const km = visibleKm(me, { cellLat: p.cell_lat, cellLng: p.cell_lng, showDistance: p.show_distance });
      const on = isOnline(p.user_id);
      return { id: p.user_id, seen: p.seen, posted: p.posted ?? 0, km, online: on, recent: on || now - p.seen < RECENT_MS };
    })
    .filter((x) => !f.online || x.online)
    .filter((x) => limitKm == null || (x.km != null && x.km < limitKm));

  // Primero la distancia (por celda; quien no tiene ubicación va al final); a igual distancia, quien está en línea va antes
  // (en Para ya se puede pedir primero a quien avisó hace menos)
  const far = Number.POSITIVE_INFINITY;
  candidates.sort((a, b) =>
    (byNewest ? b.posted - a.posted : 0) ||
    (a.km ?? far) - (b.km ?? far) ||
    Number(b.online) - Number(a.online) ||
    b.seen - a.seen ||
    // Al final el id, para que el orden no dependa de cómo devuelve las filas Postgres (y las páginas no se pisen)
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const page = candidates.slice(f.offset, f.offset + f.limit);
  const end = f.offset + page.length;
  const nextOffset = end < candidates.length && end <= MAX_OFFSET ? end : null;
  const ids = page.map((x) => x.id);
  const [details, first, ready] = await Promise.all([
    ids.length
      ? db.select({ userId: profile.userId, displayName: profile.displayName, birthdate: profile.birthdate, showAge: profile.showAge })
          .from(profile).where(inArray(profile.userId, ids))
      : [],
    firstPublicPhotos(ids),
    activeParaYa(ids),
  ]);
  const byId = new Map(details.map((d) => [d.userId, d]));

  return {
    needLocation: false,
    hasLocation: meHasLoc,
    // Mi ubicación no se actualiza hace rato: la pantalla me pide actualizarla (ver hasStaleLocation en geo.ts)
    staleLocation: meHasLoc && me.locationUpdatedAt != null && now - me.locationUpdatedAt.getTime() > STALE_LOCATION_HOURS * 3_600_000,
    hasMore: nextOffset !== null,
    nextOffset,
    total: candidates.length,
    people: page.flatMap(({ id, km, online, recent }) => {
      const d = byId.get(id);
      if (!d) return []; // borró la cuenta entre los dos pasos
      const cover = first.get(id);
      return [{
        id,
        name: d.displayName,
        age: d.showAge ? ageFrom(d.birthdate) : null,
        photo: thumbUrl(cover?.key),
        photoAi: cover?.ai ?? null,
        coverPhoto: imageUrl(cover?.key),
        // La foto se ve borrosa (eligió tapar las explícitas). No cambia el orden ni quién aparece.
        blur: blurFor({ userId: me.userId, hideExplicit: me.hideExplicit ?? false }, id, cover?.explicit ?? false),
        online,
        recent,
        favorite: favs.has(id),
        // Si cualquiera de los dos eligió esconder la distancia, km es null (ver visibleKm)
        distance: km != null ? distanceLabel(km) : null,
        ...(ready.has(id) && { paraYa: ready.get(id) }),
      }];
    }),
  };
}

export const parseNearbyFilters = (q: Record<string, string>) => filtersSchema.parse(q);
