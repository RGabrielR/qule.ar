// Con qué tropieza la gente: cuántas veces cada parte de la app rechazó algo, frenó por un límite, falló o tardó.
// Se cuentan veces, nunca personas: no se guarda quién, ni la dirección con sus IDs (solo "/users/:id"), ni el error.
//
// Cada proceso cuenta en memoria y cada FLUSH_MS suma todo junto en la base: contar no agrega nada a cada pedido.
import { lt, sql } from "drizzle-orm";
import type { MiddlewareHandler } from "hono";
import { matchedRoutes } from "hono/route";
import type { Trip } from "@mortero/shared/metrics";
import { db, schema } from "./db/index.js";
import { argentineDay } from "./metrics.js";

const { tripDaily } = schema;

const DAY = 86_400_000;
export const FLUSH_MS = 5 * 60_000;
export const SLOW_MS = 3000;
const KEEP_DAYS = 90;
const SHOWN = 30;

/** Better Auth atiende todo /api/auth/*: se cuentan solo estas direcciones, que no llevan ningún dato. */
const AUTH_ROUTES = new Set([
  "/api/auth/sign-up/email", "/api/auth/sign-in/email", "/api/auth/sign-in/social", "/api/auth/callback/google",
  "/api/auth/request-password-reset", "/api/auth/reset-password", "/api/auth/send-verification-email", "/api/auth/verify-email",
]);

type Counts = Omit<Trip, "route">;
const NONE: Counts = { total: 0, rejected: 0, limited: 0, failed: 0, slow: 0 };
let counts = new Map<string, Counts>();

function add(into: Map<string, Counts>, route: string, more: Counts) {
  const c = into.get(route) ?? { ...NONE };
  for (const key of Object.keys(NONE) as (keyof Counts)[]) c[key] += more[key];
  into.set(route, c);
}

/** La ruta como está escrita en el código ("/users/:id"), o null si no se cuenta. */
function routeOf(c: Parameters<MiddlewareHandler>[0]): string | null {
  const path = c.req.path;
  if (path.startsWith("/api/auth/")) return AUTH_ROUTES.has(path) ? path.slice(4) : null;
  // Lo que hace moderación no se cuenta
  if (path.startsWith("/api/admin/")) return null;
  const routes = matchedRoutes(c);
  const exact = (r?: { path: string }) => (r && !r.path.endsWith("*") ? r : undefined);
  // La que contestó; si cortó algo de antes (por ejemplo, el tope de tamaño), la que iba a contestar
  const route = exact(routes[c.req.routeIndex]) ?? routes.find(exact);
  return route ? route.path.replace(/^\/api/, "") : null;
}

export const countTrips: MiddlewareHandler = async (c, next) => {
  const start = performance.now();
  await next();
  const route = routeOf(c);
  if (!route) return;
  const status = c.res.status;
  // Sin sesión (401) es lo normal al abrir la app sin entrar; al iniciar sesión, en cambio, es una clave que no va
  const rejected = status >= 400 && status < 500 && status !== 429 && (status !== 401 || route.startsWith("/auth/"));
  // Al subir una foto, la demora depende del internet de cada persona
  const upload = c.req.header("content-type")?.startsWith("multipart/") ?? false;
  add(counts, `${c.req.method} ${route}`, {
    total: 1, rejected: Number(rejected), limited: Number(status === 429), failed: Number(status >= 500),
    slow: Number(!upload && performance.now() - start > SLOW_MS),
  });
};

/** Suma en la base lo contado desde la última vez. Si la base no contesta, queda para la próxima. */
export async function flushTrips(now = Date.now()): Promise<void> {
  if (!counts.size) return;
  const pending = counts;
  counts = new Map();
  const day = argentineDay(now);
  // Siempre en el mismo orden: dos procesos que suman a la vez no se traban entre sí
  const rows = [...pending].sort(([a], [b]) => (a < b ? -1 : 1)).map(([route, c]) => ({ day, route, ...c }));
  const plus = (name: keyof Counts) => sql`${tripDaily[name]} + ${sql.raw(`excluded.${name}`)}`;
  try {
    await db.insert(tripDaily).values(rows).onConflictDoUpdate({
      target: [tripDaily.day, tripDaily.route],
      set: { total: plus("total"), rejected: plus("rejected"), limited: plus("limited"), failed: plus("failed"), slow: plus("slow") },
    });
  } catch (e) {
    for (const [route, c] of pending) add(counts, route, c);
    throw e;
  }
}

/** Lo de hace más de KEEP_DAYS días se borra (lo hace el líder). */
export const sweepTrips = (now = Date.now()) => db.delete(tripDaily).where(lt(tripDaily.day, argentineDay(now - KEEP_DAYS * DAY)));

/** Los últimos 7 días, con lo que más problemas da primero. */
export async function recentTrips(now = Date.now()): Promise<Trip[]> {
  const total = (name: keyof Counts) => sql<number>`sum(${tripDaily[name]})::int`;
  const problems = sql`sum(${tripDaily.rejected} + ${tripDaily.limited} + ${tripDaily.failed} + ${tripDaily.slow})`;
  return db.select({
    route: tripDaily.route, total: total("total"), rejected: total("rejected"), limited: total("limited"),
    failed: total("failed"), slow: total("slow"),
  }).from(tripDaily).where(sql`${tripDaily.day} > ${argentineDay(now - 7 * DAY)}`)
    .groupBy(tripDaily.route).having(sql`${problems} > 0`)
    // Las fallas primero: son errores nuestros. Un rechazo puede ser la app cuidando algo
    .orderBy(sql`sum(${tripDaily.failed}) desc`, sql`${problems} desc`, tripDaily.route).limit(SHOWN);
}
