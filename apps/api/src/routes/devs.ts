// Sección para devs (ver devs.ts).
import { Hono } from "hono";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import {
  authorizeDevKey, deleteDevKey, deleteDevSuggestion, devKeyExpiry, finishSuggestion, getDevSuggestion, listDevSuggestions,
  releaseSuggestion, takeSuggestion, userForDevKey,
} from "../devs.js";
import { requireUser, type AppEnv } from "../lib.js";
import { accessFor, can, logAction, MODERATION_PERMISSIONS, requireAccess } from "../staff.js";
import { isSuspended } from "../suspensionStatus.js";
import { needsEmailVerification } from "../verification.js";

export const devRoutes = new Hono<AppEnv>();

/** La sesión de la app o la clave de un agente (Authorization: Bearer …), que pide siempre el permiso Devs. */
const requireUserOrKey = createMiddleware<AppEnv>(async (c, next) => {
  const key = /^Bearer (\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
  if (!key) return requireUser(c, next);
  const found = await userForDevKey(key);
  if (!found || needsEmailVerification(found.user) || isSuspended(found.profile) || !(await can(found.user, "dev"))) {
    throw new HTTPException(401, { message: "Falta autorizar el acceso, o ya venció (dura un día)." });
  }
  c.set("user", found.user);
  c.set("profile", found.profile);
  await next();
});

devRoutes.use("/devs/*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

// Leer, todo el equipo; tomar, solo con el permiso Devs. La clave alcanza para las sugerencias y para cortarse
// sola, no para borrarlas ni para autorizar otra: eso va con la sesión.
const gone = () => new HTTPException(404, { message: "Esa sugerencia ya no está" });
const read = [requireUserOrKey, requireAccess(...MODERATION_PERMISSIONS, "dev")] as const;
const take = [requireUserOrKey, requireAccess("dev")] as const;
const session = [requireUser, requireAccess("dev")] as const;

devRoutes.get("/devs/suggestions", ...read, async (c) => c.json(await listDevSuggestions(c.get("user").id)));

devRoutes.get("/devs/suggestions/:id", ...read, async (c) => {
  const found = await getDevSuggestion(c.req.param("id"), c.get("user").id);
  if (!found) throw gone();
  return c.json(found);
});

devRoutes.post("/devs/suggestions/:id/take", ...take, async (c) => {
  const id = c.req.param("id");
  const me = c.get("user").id;
  const ok = await takeSuggestion(id, me);
  const now = await getDevSuggestion(id, me);
  if (!now) throw gone();
  if (!ok) throw new HTTPException(409, { message: now.doneAt ? "Esa sugerencia ya está hecha" : "Ya la está haciendo otra persona" });
  return c.json(now);
});

for (const [action, run] of [["release", releaseSuggestion], ["done", finishSuggestion]] as const) {
  devRoutes.post(`/devs/suggestions/:id/${action}`, requireUserOrKey, requireAccess("dev", "suggestions"), async (c) => {
    const id = c.req.param("id");
    const me = c.get("user");
    const ok = await run(id, me.id, (await accessFor(me)).includes("suggestions"));
    const now = await getDevSuggestion(id, me.id);
    if (!now) throw gone();
    if (!ok) throw new HTTPException(403, { message: "Solo la puede cambiar quien la está haciendo" });
    return c.json(now);
  });
}

devRoutes.delete("/devs/suggestions/:id", requireUser, requireAccess("suggestions"), async (c) => {
  const id = c.req.param("id");
  if (!(await deleteDevSuggestion(id))) throw gone();
  await logAction(c.get("user").id, "borró una sugerencia de devs", id);
  return c.json({ ok: true });
});

devRoutes.get("/devs/key", ...session, async (c) => c.json({ expiresAt: await devKeyExpiry(c.get("user").id) }));

/** Autoriza al agente que mostró este link (ver scripts/sugerencias.mjs). */
devRoutes.post("/devs/key", ...session, async (c) => {
  const r = z.object({ hash: z.string().regex(/^[\da-f]{64}$/) }).safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: "Ese link está incompleto. Pedí uno nuevo desde la terminal." });
  const me = c.get("user").id;
  const expiresAt = await authorizeDevKey(me, r.data.hash);
  if (!expiresAt) throw new HTTPException(409, { message: "Ese link ya se usó. Pedí uno nuevo desde la terminal." });
  await logAction(me, "autorizó por un día a su agente de devs", me);
  return c.json({ expiresAt });
});

devRoutes.delete("/devs/key", ...take, async (c) => {
  await deleteDevKey(c.get("user").id);
  return c.json({ ok: true });
});
