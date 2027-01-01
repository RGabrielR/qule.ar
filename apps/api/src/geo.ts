import { sql } from "drizzle-orm";

/**
 * Privacidad de ubicación.
 *
 * 1. La posición exacta nunca se guarda: se redondea al centro de una celda de ~500 m.
 * 2. La distancia se calcula entre centros de celda y se muestra en tramos gruesos
 *    ("a menos de 1 km", "3 km", "15 km"). Así no se puede triangular a nadie
 *    moviéndose y comparando distancias: lo máximo que se puede saber es la celda.
 */

const CELL_DEG_LAT = 0.0045; // ~500 m

export function snapToCell(lat: number, lng: number): { lat: number; lng: number } {
  const row = Math.floor(lat / CELL_DEG_LAT);
  const cLat = (row + 0.5) * CELL_DEG_LAT;
  // Las celdas mantienen ~500 m de ancho a cualquier latitud
  const lngStep = CELL_DEG_LAT / Math.max(Math.cos((cLat * Math.PI) / 180), 0.01);
  const col = Math.floor(lng / lngStep);
  const cLng = (col + 0.5) * lngStep;
  return { lat: round6(cLat), lng: round6(cLng) };
}

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371;
  const dLat = ((bLat - aLat) * Math.PI) / 180;
  const dLng = ((bLng - aLng) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((aLat * Math.PI) / 180) * Math.cos((bLat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}

type Located = { cellLat: number | null; cellLng: number | null; showDistance: boolean };

/**
 * Ubicación vieja (issue #507): si alguien siguió usando la app más de STALE_LOCATION_HOURS después de su última
 * ubicación, la app no la pudo actualizar (no le dio permiso, rechazó el cartel o cerró la pestaña antes) y puede
 * estar en otro lado. Su distancia no se muestra, ni se usa para ordenar ni para filtrar, hasta que la actualice.
 * Quien no entra hace días no cuenta: la ubicación es de la última vez que estuvo.
 */
export const STALE_LOCATION_HOURS = 12;

type Dated = { locationUpdatedAt: Date | null; lastSeenAt: Date };

export function hasStaleLocation(p: Dated): boolean {
  return p.locationUpdatedAt != null && p.lastSeenAt.getTime() - p.locationUpdatedAt.getTime() > STALE_LOCATION_HOURS * 3_600_000;
}

/** Lo mismo que hasStaleLocation, al revés y en SQL. `table` es cómo se llama el perfil en la consulta. */
export const currentLocation = (table: "p" | "profile") => sql.raw(
  `(${table}.location_updated_at is null or ${table}.last_seen_at - ${table}.location_updated_at <= interval '${STALE_LOCATION_HOURS} hours')`,
);
/** Para las consultas que llaman `p` al perfil. */
export const CURRENT_LOCATION = currentLocation("p");

/** La celda de una persona, o ninguna si quedó vieja (ver hasStaleLocation). */
export function currentCell<T extends Located & Dated>(p: T): T {
  return hasStaleLocation(p) ? { ...p, cellLat: null, cellLng: null } : p;
}

/**
 * Distancia entre dos personas, solo si las dos tienen ubicación y ninguna la escondió. Si alguna la escondió,
 * es null para todo: no se muestra, pero tampoco se usa para ordenar ni para filtrar. Si se usara para ordenar
 * ("más cerca primero"), cualquiera podría ubicar igual a quien la escondió moviendo su propia ubicación.
 */
export function visibleKm(me: Located, other: Located): number | null {
  if (!me.showDistance || !other.showDistance) return null;
  if (me.cellLat == null || me.cellLng == null || other.cellLat == null || other.cellLng == null) return null;
  return distanceKm(me.cellLat, me.cellLng, other.cellLat, other.cellLng);
}

/** Tramo de distancia que se muestra. Nunca el número exacto. */
export function distanceLabel(km: number): string {
  if (km < 1) return "a menos de 1 km";
  if (km < 10) return `${Math.round(km)} km`;
  if (km < 100) return `${Math.round(km / 5) * 5} km`;
  return "más de 100 km";
}

/**
 * Hasta dónde llega el filtro "hasta `max` km": el borde de arriba del tramo que dice `max` km. Así el filtro
 * deja pasar exactamente a quienes se ven con un tramo de `max` km o menos, y no dice nada más fino que lo que ya
 * muestra la ficha: "hasta 2 km" es lo mismo que mirar si la ficha dice "a menos de 1 km", "1 km" o "2 km".
 */
export function distanceFilterKm(max: number): number {
  if (max < 10) return max + 0.5;
  if (max < 100) return max + 2.5;
  return Number.POSITIVE_INFINITY;
}

/**
 * Caja de búsqueda alrededor de un punto: contiene a todo lo que está a `km` o menos (un poco más grande, nunca más
 * chica). Para el ancho se usa la latitud del borde más cercano al polo, donde un grado de longitud mide menos.
 */
export function boundingBox(lat: number, lng: number, km: number) {
  const dLat = (km * 1.01) / 111;
  const poleward = Math.min(Math.abs(lat) + dLat, 89.9);
  const dLng = (km * 1.01) / (111 * Math.max(Math.cos((poleward * Math.PI) / 180), 0.01));
  return { minLat: lat - dLat, maxLat: lat + dLat, minLng: lng - dLng, maxLng: lng + dLng };
}
