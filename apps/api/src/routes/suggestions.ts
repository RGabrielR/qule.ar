// Buzón de sugerencias (ver suggestions.ts).
import { SUGGESTION_KINDS, SUGGESTION_MAX, SUGGESTION_MIN, SUGGESTION_TITLE_MAX } from "@mortero/shared/suggestions";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { requireProfile, requireUser, type AppEnv } from "../lib.js";
import { limit } from "../ratelimit.js";
import { can, logAction, MODERATION_PERMISSIONS, requireAccess } from "../staff.js";
import { addSuggestion, discardSuggestion, githubReady, listSuggestions, MAX_LISTED, passToDevs, publishSuggestion } from "../suggestions.js";

export const suggestionRoutes = new Hono<AppEnv>();

const text = z.string().trim().min(SUGGESTION_MIN, "Contanos un poco más").max(SUGGESTION_MAX);

suggestionRoutes.post("/suggestions", requireUser, requireProfile, async (c) => {
  const r = z.object({ kind: z.enum(SUGGESTION_KINDS), body: text, aiNotice: z.boolean().optional() }).safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: "Elegí de qué se trata y contanos un poco más" });
  await limit(c.get("user").id, "suggestion");
  await addSuggestion(r.data.kind, r.data.body, r.data.aiNotice);
  return c.json({ ok: true });
});

// requireUser y que sea del equipo ya lo piden adminRoutes para todo /admin/*; acá se repite para no depender del orden
// Leerlo, cualquiera de moderación; publicar, pasar a devs y descartar, solo con el permiso Sugerencias
suggestionRoutes.use("/admin/suggestions", requireUser, requireAccess(...MODERATION_PERMISSIONS));
suggestionRoutes.use("/admin/suggestions/:id/*", requireUser, requireAccess("suggestions"));
suggestionRoutes.use("/admin/suggestions/:id", requireUser, requireAccess("suggestions"));

suggestionRoutes.get("/admin/suggestions", async (c) => {
  c.header("Cache-Control", "no-store");
  const limit = z.coerce.number().int().min(1).max(MAX_LISTED).optional().catch(undefined).parse(c.req.query("limit"));
  const [list, canManage] = await Promise.all([listSuggestions(limit), can(c.get("user"), "suggestions")]);
  return c.json({ ...list, canManage, githubReady: githubReady() });
});

const reviewed = z.object({ title: z.string().trim().min(5).max(SUGGESTION_TITLE_MAX), body: text });

/** Pasa a devs el texto tal como lo dejó quien lo revisó. */
suggestionRoutes.post("/admin/suggestions/:id/devs", async (c) => {
  const r = reviewed.safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: "Falta el título o el texto" });
  const id = c.req.param("id");
  const passed = await passToDevs(id, r.data.title, r.data.body);
  if (passed === "no-notice") throw new HTTPException(409, { message: "Se mandó antes del aviso de IA, así que no se puede pasar a devs" });
  if (passed === "gone") throw new HTTPException(409, { message: "Esa sugerencia ya la revisó otra persona" });
  await logAction(c.get("user").id, "pasó una sugerencia a devs", id);
  return c.json({ ok: true });
});

/** Publica el texto tal como lo dejó quien lo revisó. */
suggestionRoutes.post("/admin/suggestions/:id/publish", async (c) => {
  const r = reviewed.safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: "Falta el título o el texto" });
  if (!githubReady()) throw new HTTPException(503, { message: "Falta configurar GitHub en el servidor" });
  const id = c.req.param("id");
  let url: string | null;
  try {
    url = await publishSuggestion(id, r.data.title, r.data.body);
  } catch (e) {
    console.error("Buzón de sugerencias", (e as Error).message);
    throw new HTTPException(502, { message: "GitHub no respondió. Probá de nuevo en un rato." });
  }
  if (!url) throw new HTTPException(409, { message: "Esa sugerencia ya la revisó otra persona o la está publicando" });
  await logAction(c.get("user").id, "publicó una sugerencia", id, url);
  return c.json({ url });
});

suggestionRoutes.delete("/admin/suggestions/:id", async (c) => {
  const id = c.req.param("id");
  if (!(await discardSuggestion(id))) throw new HTTPException(404, { message: "Esa sugerencia ya no está" });
  await logAction(c.get("user").id, "descartó una sugerencia", id);
  return c.json({ ok: true });
});
