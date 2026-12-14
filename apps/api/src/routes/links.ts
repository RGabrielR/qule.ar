// Chequear un link de un chat antes de abrirlo (ver linkSafety.ts).
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { isDangerousLink } from "../linkSafety.js";
import { requireUser, type AppEnv } from "../lib.js";
import { limit } from "../ratelimit.js";

export const linkRoutes = new Hono<AppEnv>();
linkRoutes.use("/links/*", requireUser);

/** El link va en el cuerpo, no en la dirección, y no se guarda ni se anota en ningún lado. */
linkRoutes.post("/links/check", async (c) => {
  const me = c.get("user");
  await limit(me.id, "linkCheck");
  const r = z.object({ url: z.string().url().max(2048) }).safeParse(await c.req.json().catch(() => ({})));
  if (!r.success) throw new HTTPException(400, { message: "Link inválido" });
  return c.json({ dangerous: isDangerousLink(r.data.url) });
});
