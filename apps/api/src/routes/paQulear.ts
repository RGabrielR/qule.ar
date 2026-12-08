// "Pa' qulear" (ver paQulear.ts). La lista de quiénes están es /nearby?paqulear=1.
import { PA_QULEAR_MAX_PHOTOS, PA_QULEAR_TEXT_MAX } from "@mortero/shared/paQulear";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { aiOriginOf } from "../aiOrigin.js";
import { requireProfile, requireUser, type AppEnv } from "../lib.js";
import { checkMinorSignals } from "../moderation.js";
import { stripBidiControls } from "../names.js";
import { addPaQulearPhoto, endPaQulear, myPaQulear, startPaQulear } from "../paQulear.js";
import { limit } from "../ratelimit.js";
import { deleteImage, MAX_UPLOAD_BYTES, saveImage } from "../storage.js";

export const paQulearRoutes = new Hono<AppEnv>();
paQulearRoutes.use("/pa-qulear", requireUser, requireProfile);
paQulearRoutes.use("/pa-qulear/*", requireUser, requireProfile);

paQulearRoutes.get("/pa-qulear", async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json(await myPaQulear(c.get("user").id));
});

paQulearRoutes.post("/pa-qulear", async (c) => {
  const me = c.get("profile")!;
  const r = z.object({ text: z.string().transform(stripBidiControls).pipe(z.string().trim().max(PA_QULEAR_TEXT_MAX)) })
    .safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: `La descripción puede tener hasta ${PA_QULEAR_TEXT_MAX} caracteres` });
  if (me.incognito) throw new HTTPException(409, { message: "Estás en incógnito y nadie te vería. Desactivalo y volvé a probar." });
  const text = r.data.text || null;
  if (!(await startPaQulear(me.userId, text))) throw new HTTPException(409, { message: "Ya lo usaste hoy. Mañana tenés otra media hora." });
  if (text) await checkMinorSignals({ userId: me.userId, name: me.displayName }, { "su pa' qulear": text });
  return c.json(await myPaQulear(me.userId));
});

paQulearRoutes.post("/pa-qulear/photos", async (c) => {
  const id = c.get("user").id;
  await limit(id, "upload");
  if (!(await myPaQulear(id)).active) throw new HTTPException(409, { message: "Tu media hora ya terminó" });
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
    added = await addPaQulearPhoto(id, key, ai);
  } finally {
    if (!added) await deleteImage(key);
  }
  if (!added) throw new HTTPException(409, { message: `Podés poner hasta ${PA_QULEAR_MAX_PHOTOS} fotos mientras dure tu media hora` });
  return c.json(await myPaQulear(id));
});

paQulearRoutes.delete("/pa-qulear", async (c) => {
  const id = c.get("user").id;
  await endPaQulear(id);
  return c.json(await myPaQulear(id));
});
