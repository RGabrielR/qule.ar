import type { AuthUser } from "./auth.js";
import { remember, sessionCookie } from "./fileCache.js";
import { broadcast, onBroadcast } from "./shared.js";

/**
 * Recuerda un minuto de quién es cada sesión. Antes, cada pedido buscaba la sesión y la cuenta en la base: dos
 * consultas que casi siempre contestan lo mismo.
 *
 * Qué NO se recuerda: el perfil. Se lee en cada pedido (ver requireUser), así una suspensión, un cambio de ubicación
 * o de privacidad valen al toque. La única excepción es la suspensión al pedir fotos (ver fileAccess.ts).
 *
 * Cuándo se olvida, en todos los procesos: al cerrar sesión, cambiar la contraseña, confirmar el mail o cambiar los
 * datos de la cuenta (databaseHooks en auth.ts), y al suspender o borrar una cuenta (forgetSessions a mano, porque
 * esos borran las sesiones directo en la base). Si un aviso se perdiera, el minuto es el límite.
 */

export const SESSION_MS = 60_000;

type Suspension = { suspendedAt: Date | null; suspendedUntil: Date | null } | undefined;
export type Remembered = {
  user: AuthUser;
  until: number;
  /** Solo para /api/files: si la cuenta está suspendida, según el perfil. Se lee una vez por sesión recordada. */
  suspension?: Promise<Suspension>;
};
type Found = { user: AuthUser; session: { expiresAt: Date } } | null;

const sessions = new Map<string, Remembered>();
/** Búsquedas en curso: al abrir la app salen varios pedidos juntos, y alcanza con buscar una vez. */
const loading = new Map<string, Promise<Remembered | null>>();
/** Sube con cada olvido: lo que se leyó de la base antes de un olvido no se guarda después. */
let forgets = 0;

/**
 * La sesión de estos encabezados, o null si no hay. `load` la busca en la base y valida la firma de la cookie.
 * La clave es la cookie entera, con su firma: solo entra acá una que ya se validó.
 */
export async function rememberedSession(cookieHeader: string | undefined, load: () => Promise<Found>, now = Date.now()): Promise<Remembered | null> {
  const cookie = sessionCookie(cookieHeader);
  const fresh = async () => {
    const before = forgets;
    const found = await load();
    if (!found) return null;
    // Congelada: la comparten varios pedidos, ninguno la puede cambiar para los demás
    const entry: Remembered = { user: Object.freeze({ ...found.user }), until: Math.min(now + SESSION_MS, found.session.expiresAt.getTime()) };
    if (cookie && before === forgets) remember(sessions, cookie, entry);
    return entry;
  };
  if (!cookie) return fresh();
  const saved = sessions.get(cookie);
  if (saved) {
    if (saved.until > now) return saved;
    sessions.delete(cookie);
  }
  const pending = loading.get(cookie);
  if (pending) return pending;
  const search = fresh().finally(() => { if (loading.get(cookie) === search) loading.delete(cookie); });
  loading.set(cookie, search);
  return search;
}

/** Olvida las sesiones de una cuenta en todos los procesos. Llamar después de borrarlas o de cambiar la cuenta. */
export function forgetSessions(userId: unknown) {
  if (typeof userId === "string") broadcast("forgetSessions", userId);
}

onBroadcast("forgetSessions", (userId) => {
  forgets++;
  loading.clear(); // que nadie se sume a una búsqueda que empezó antes
  for (const [cookie, s] of sessions) if (s.user.id === userId) sessions.delete(cookie);
});

/** Saca las vencidas, para no tenerlas en memoria hasta que alguien vuelva. */
setInterval(() => {
  const now = Date.now();
  for (const [cookie, s] of sessions) if (s.until <= now) sessions.delete(cookie);
}, SESSION_MS).unref();
