// Cuánto tarda en aparecer cada pantalla en el celu de la gente (docs/NUMEROS.md).
//
// - La app manda el nombre de la pantalla y los milisegundos, sin la sesión: acá no se sabe de quién son, ni se mira.
// - Se suman por día en tramos. No se guarda cada medición, ni la hora, ni la IP, ni el tipo de teléfono.
// - Cada proceso suma en memoria y lo pasa a la base cada tanto, como los tropiezos (ver trips.ts).
import { lt, sql } from "drizzle-orm";
import { TIMED_SCREENS, TIMING_STEPS, timingGoal, type TimedScreen, type Timing, type TimingSummary } from "@mortero/shared/timings";
import { db, schema } from "./db/index.js";
import { argentineDay } from "./metrics.js";

const { timingDaily } = schema;

const DAY = 86_400_000;
const KEEP_DAYS = 90;
/** Con menos veces que esto, el porcentaje no dice nada. */
export const MIN_TIMES = 20;
/** Como no se sabe quién manda, el tope es para todos juntos y por proceso: que nadie pueda llenar los números. */
export const MAX_PER_MINUTE = 1200;

let counts = new Map<string, { screen: TimedScreen; upTo: number; times: number }>();
let minute = { at: 0, used: 0 };

function add(screen: TimedScreen, upTo: number, times: number) {
  const key = `${screen} ${upTo}`;
  const c = counts.get(key) ?? { screen, upTo, times: 0 };
  c.times += times;
  counts.set(key, c);
}

/** Suma lo que mandó la app. Devuelve si entró (pasado el tope del minuto, se descarta). */
export function recordTimings(timings: Timing[], now = Date.now()): boolean {
  const at = Math.floor(now / 60_000);
  if (minute.at !== at) minute = { at, used: 0 };
  if (minute.used + timings.length > MAX_PER_MINUTE) return false;
  minute.used += timings.length;
  for (const { screen, ms } of timings) add(screen, TIMING_STEPS.find((step) => ms <= step) ?? TIMING_STEPS[TIMING_STEPS.length - 1], 1);
  return true;
}

/** Pasa a la base lo sumado desde la última vez. Si la base no contesta, queda para la próxima. */
export async function flushTimings(now = Date.now()): Promise<void> {
  if (!counts.size) return;
  const pending = counts;
  counts = new Map();
  const day = argentineDay(now);
  // Siempre en el mismo orden: dos procesos que suman a la vez no se traban entre sí
  const rows = [...pending].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, c]) => ({ day, ...c }));
  try {
    await db.insert(timingDaily).values(rows).onConflictDoUpdate({
      target: [timingDaily.day, timingDaily.screen, timingDaily.upTo],
      set: { times: sql`${timingDaily.times} + excluded.times` },
    });
  } catch (e) {
    for (const { screen, upTo, times } of pending.values()) add(screen, upTo, times);
    throw e;
  }
}

/** Lo de hace más de KEEP_DAYS días se borra (lo hace el líder). */
export const sweepTimings = (now = Date.now()) => db.delete(timingDaily).where(lt(timingDaily.day, argentineDay(now - KEEP_DAYS * DAY)));

/** Los últimos 7 días, una fila por pantalla. */
export async function recentTimings(now = Date.now()): Promise<TimingSummary[]> {
  const rows = await db.select({ screen: timingDaily.screen, upTo: timingDaily.upTo, times: sql<number>`sum(${timingDaily.times})::int` })
    .from(timingDaily).where(sql`${timingDaily.day} > ${argentineDay(now - 7 * DAY)}`)
    .groupBy(timingDaily.screen, timingDaily.upTo).orderBy(timingDaily.upTo);
  return TIMED_SCREENS.map((screen) => {
    const goal = timingGoal(screen);
    const mine = rows.filter((r) => r.screen === screen);
    const sum = (list: typeof mine) => list.reduce((total, r) => total + r.times, 0);
    const of = sum(mine);
    if (of < MIN_TIMES) return { screen, goal, result: null };
    let seen = 0;
    const most = mine.find((r) => (seen += r.times) >= of * 0.9)!.upTo;
    return { screen, goal, result: { n: sum(mine.filter((r) => r.upTo <= goal)), of, most } };
  });
}
