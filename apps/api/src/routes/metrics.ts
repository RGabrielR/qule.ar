// Números de la app, para el equipo de desarrollo. Con el permiso Números (ver staff.ts) no se entra a moderación.
import { Hono } from "hono";
import { requireUser, type AppEnv } from "../lib.js";
import { latestMetrics } from "../metrics.js";
import { METRICS_PERMISSION, requireAccess } from "../staff.js";

export const metricsRoutes = new Hono<AppEnv>();

metricsRoutes.get("/metrics", requireUser, requireAccess(METRICS_PERMISSION), async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(await latestMetrics());
});
