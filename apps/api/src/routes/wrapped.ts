import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { requireProfile, requireUser, type AppEnv } from "../lib.js";
import { limit } from "../ratelimit.js";
import { isOwner } from "../staff.js";
import { voteWrapped, wrappedResults, wrappedState } from "../wrapped.js";

export const wrappedRoutes = new Hono<AppEnv>();
wrappedRoutes.use("/wrapped", requireUser, requireProfile);
wrappedRoutes.use("/wrapped/*", requireUser, requireProfile);

/** La votación de los Wrapped mientras está abierta: categorías y en cuáles ya votaste. 204 el resto del año. */
wrappedRoutes.get("/wrapped", async (c) => {
  c.header("Cache-Control", "no-store");
  const state = await wrappedState(c.get("user").id);
  return state ? c.json(state) : c.body(null, 204);
});

wrappedRoutes.post("/wrapped/vote", async (c) => {
  const me = c.get("user");
  const r = z.object({ categoryId: z.string().max(60), optionId: z.string().max(60) }).safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: "Voto inválido" });
  await limit(me.id, "wrappedVote");
  const result = await voteWrapped(me.id, r.data.categoryId, r.data.optionId);
  if (result === "invalid") throw new HTTPException(400, { message: "Esa opción no existe" });
  if (result === "closed") throw new HTTPException(403, { message: "La votación no está abierta" });
  // "already": ya habías votado en esa categoría; el primer voto es el que cuenta
  return c.json({ ok: true, already: result === "already" });
});

/** Los resultados, para anunciarlos en las redes. Solo administración general: son totales, sin quién votó. */
wrappedRoutes.get("/wrapped/results", async (c) => {
  if (!isOwner(c.get("user"))) throw new HTTPException(403, { message: "No tenés permiso" });
  c.header("Cache-Control", "no-store");
  return c.json(await wrappedResults());
});
