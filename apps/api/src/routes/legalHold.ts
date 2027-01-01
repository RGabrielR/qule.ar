// Datos conservados por un posible delito (ver legalHold.ts). Solo la administración general, y acá solo se ve qué casos
// hay y hasta cuándo: los datos no salen por la app.
import { and, asc, eq, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { db, schema } from "../db/index.js";
import { extendHold, holdManually, MAX_YEARS, releaseHold } from "../legalHold.js";
import type { AppEnv } from "../lib.js";
import { logAction, requireAccess } from "../staff.js";

const { legalHold, user } = schema;

export const legalHoldRoutes = new Hono<AppEnv>();
legalHoldRoutes.use("*", requireAccess("owner"), async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

legalHoldRoutes.get("/", async (c) => {
  const rows = await db.select({
    id: legalHold.id, userId: legalHold.userId, name: legalHold.name, source: legalHold.source, reason: legalHold.reason,
    createdAt: legalHold.createdAt, accountDeletedAt: legalHold.accountDeletedAt, expiresAt: legalHold.expiresAt,
    reports: sql<number>`jsonb_array_length(${legalHold.reportIds})`,
  }).from(legalHold).orderBy(asc(legalHold.expiresAt)).limit(500);
  return c.json(rows.map((r) => ({
    ...r, createdAt: r.createdAt.toISOString(), accountDeletedAt: r.accountDeletedAt?.toISOString() ?? null, expiresAt: r.expiresAt.toISOString(),
  })));
});

legalHoldRoutes.post("/", async (c) => {
  const { userId, withId, reason } = z.object({
    userId: z.string().min(1).max(200),
    withId: z.string().trim().max(200).optional().transform((v) => v || undefined),
    reason: z.string().trim().min(10).max(500),
  }).parse(await c.req.json());
  if (withId === userId) throw new HTTPException(400, { message: "Poné el ID de la otra persona" });
  const [u] = await db.select({ id: user.id }).from(user).where(eq(user.id, userId));
  if (!u) throw new HTTPException(404, { message: "Esa cuenta no existe" });
  const id = await holdManually(userId, { reason, withId, by: c.get("user").id });
  if (!id) throw new HTTPException(404, { message: "No hay una charla entre esas dos cuentas. Revisá el ID" });
  return c.json({ id });
});

legalHoldRoutes.post("/:id/extend", async (c) => {
  const { reason, caseNumber } = z.object({
    reason: z.string().trim().min(10).max(500),
    caseNumber: z.string().trim().max(100).optional().transform((v) => v || undefined),
  }).parse(await c.req.json().catch(() => null));
  const extended = await extendHold(c.req.param("id"), { reason, caseNumber, by: c.get("user").id });
  if (!extended) throw new HTTPException(404, { message: "Ese caso ya no está" });
  if (extended === "needsCase") throw new HTTPException(400, { message: `Para pasar los ${MAX_YEARS} años hace falta el número de la causa o del pedido` });
  return c.json({ expiresAt: extended.expiresAt.toISOString() });
});

/** Dejar de conservar. Los que vienen de un reporte se borran al descartar el reporte, no desde acá. */
legalHoldRoutes.post("/:id/release", async (c) => {
  const id = c.req.param("id");
  const [hold] = await db.select({ userId: legalHold.userId }).from(legalHold).where(and(eq(legalHold.id, id), eq(legalHold.source, "manual")));
  if (!hold) throw new HTTPException(404, { message: "Ese caso ya no está, o depende de un reporte" });
  await releaseHold(id);
  await logAction(c.get("user").id, "Dejó de conservar datos por un posible delito", hold.userId);
  return c.json({ ok: true });
});
