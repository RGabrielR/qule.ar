// "Para ya" (ver paraYa.ts). La lista de quiénes están es /nearby?paraya=1.
import { PARA_YA_MAX_PHOTOS, PARA_YA_TEXT_MAX } from "@mortero/shared/paraYa";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { aiOriginOf } from "../aiOrigin.js";
import { requireProfile, requireUser, type AppEnv } from "../lib.js";
import { checkMinorSignals, deleteImageUnlessEvidence } from "../moderation.js";
import { stripBidiControls } from "../names.js";
import { addParaYaPhoto, endParaYa, myParaYa, startParaYa } from "../paraYa.js";
import { limit } from "../ratelimit.js";
import { MAX_UPLOAD_BYTES, saveImage } from "../storage.js";

export const paraYaRoutes = new Hono<AppEnv>();
paraYaRoutes.use("/para-ya", requireUser, requireProfile);
paraYaRoutes.use("/para-ya/*", requireUser, requireProfile);

paraYaRoutes.get("/para-ya", async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(await myParaYa(c.get("user").id));
});

paraYaRoutes.post("/para-ya", async (c) => {
  const me = c.get("profile")!;
  const r = z.object({ text: z.string().transform(stripBidiControls).pipe(z.string().trim().max(PARA_YA_TEXT_MAX)) })
    .safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: `La descripción puede tener hasta ${PARA_YA_TEXT_MAX} caracteres` });
  if (me.incognito) throw new HTTPException(409, { message: "Estás en incógnito y nadie te vería. Desactivalo y volvé a probar." });
  const text = r.data.text || null;
  if (!(await startParaYa(me.userId, text))) throw new HTTPException(409, { message: "Ya lo usaste hoy. Mañana tenés otra media hora." });
  if (text) await checkMinorSignals({ userId: me.userId, name: me.displayName }, { "su para ya": text });
  return c.json(await myParaYa(me.userId));
});

paraYaRoutes.post("/para-ya/photos", async (c) => {
  const id = c.get("user").id;
  await limit(id, "upload");
  if (!(await myParaYa(id)).active) throw new HTTPException(409, { message: "Tu media hora ya terminó" });
  const body = await c.req.parseBody();
  const file = body.file;
  if (!(file instanceof File)) throw new HTTPException(400, { message: "Falta el archivo" });
  if (file.size > MAX_UPLOAD_BYTES) throw new HTTPException(413, { message: "La foto pesa demasiado (máx. 12 MB)" });
  const bytes = await file.arrayBuffer();
  const ai = await aiOriginOf(bytes, body.ai);
  let key: string;
  try {
    key = await saveImage(bytes);
  } catch {
    throw new HTTPException(400, { message: "No pudimos leer esa imagen" });
  }
  let added = false;
  try {
    added = await addParaYaPhoto(id, key, ai);
  } finally {
    if (!added) await deleteImageUnlessEvidence(key);
  }
  if (!added) throw new HTTPException(409, { message: `Podés poner hasta ${PARA_YA_MAX_PHOTOS} fotos mientras dure tu media hora` });
  return c.json(await myParaYa(id));
});

paraYaRoutes.delete("/para-ya", async (c) => {
  const id = c.get("user").id;
  await endParaYa(id);
  return c.json(await myParaYa(id));
});
