// Números de la app, para el equipo de desarrollo. Con el permiso Números (ver staff.ts) no se entra a moderación.
import { Hono } from "hono";
import { z } from "zod";
import { requireUser, type AppEnv } from "../lib.js";
import { latestMetrics } from "../metrics.js";
import { recentTrips } from "../trips.js";
import { MAX_TIMING_MS, MAX_TIMINGS, TIMED_SCREENS } from "@mortero/shared/timings";
import { recentTimings, recordTimings } from "../timings.js";
import { METRICS_PERMISSION, requireAccess } from "../staff.js";

export const metricsRoutes = new Hono<AppEnv>();

metricsRoutes.get("/metrics", requireUser, requireAccess(METRICS_PERMISSION), async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(await latestMetrics());
});

/** Con qué tropieza la gente en los últimos 7 días (ver trips.ts). */
metricsRoutes.get("/metrics/trips", requireUser, requireAccess(METRICS_PERMISSION), async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(await recentTrips());
});

const timingsInput = z.object({
  timings: z.array(z.object({ screen: z.enum(TIMED_SCREENS), ms: z.number().int().min(0).max(MAX_TIMING_MS) })).min(1).max(MAX_TIMINGS),
});

/** Cuánto tardaron las pantallas en un celu. Sin requireUser a propósito: no se quiere saber de quién es (ver timings.ts). */
metricsRoutes.post("/timings", async (c) => {
  const parsed = timingsInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return c.json({ error: "Datos inválidos" }, 400);
  recordTimings(parsed.data.timings);
  return c.json({ ok: true });
});

metricsRoutes.get("/metrics/timings", requireUser, requireAccess(METRICS_PERMISSION), async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(await recentTimings());
});
