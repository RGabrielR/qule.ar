export const NEARBY_PAGE_SIZE = 60;

/** Quien no entra hace más de estos días no aparece en Gente. Vuelve solo apenas abre la app. */
export const INACTIVE_DAYS = 14;

/** Desde cuándo se avisa que la propia ubicación quedó vieja. */
export const STALE_LOCATION_MS = 24 * 3_600_000;

/**
 * Paradas de la barrita de distancia de los filtros de Gente, en km. Después de la última viene "sin límite".
 * Coinciden con los tramos que se muestran en cada perfil (ver distanceLabel en apps/api/src/geo.ts).
 */
export const DISTANCE_STEPS = [1, 2, 5, 10, 25, 50] as const;

/** Letras que hay que escribir para buscar a alguien por su nombre al invitar a un grupo. */
export const INVITE_SEARCH_MIN = 3;
