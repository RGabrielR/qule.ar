import { and, asc, desc, eq, gt, inArray, isNull, lt, ne, not, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { aiOriginOf } from "../aiOrigin.js";
import { db, schema } from "../db/index.js";
import { authorsFor, messageKey, newId, requireProfile, requireUser, type AppEnv } from "../lib.js";
import { MAX_UPLOAD_BYTES, readImage, saveImage } from "../storage.js";
import { deleteImageUnlessEvidence } from "../moderation.js";
import { deleteFileDurably } from "../deletions.js";
import { activeSuspension } from "../suspensionStatus.js";
import { limit } from "../ratelimit.js";
import { burnViewerMark } from "../viewerMark.js";
import { viewerLabel } from "../viewerLabel.js";
import {
  canViewStory, hiddenStoryAuthors, MAX_ACTIVE_STORIES, STORY_AUTHOR_PAGE_SIZE, STORY_AUTHOR_SCAN, STORY_TTL_MS,
  storyIsGone, storyOut, type Story, type StoryPerson,
} from "../stories.js";

const { story, profile } = schema;

export const storyRoutes = new Hono<AppEnv>();
storyRoutes.use("/stories", requireUser, requireProfile);
storyRoutes.use("/stories/*", requireUser, requireProfile);

/** Publica una historia. Acepta una foto, opcionalmente con la marca de IA que detectó la web. */
storyRoutes.post("/stories", async (c) => {
  const me = c.get("user");
  await limit(me.id, "storyUpload");

  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File) || !file.size || file.type.startsWith("video/")) {
    throw new HTTPException(400, { message: "Elegí una foto para tu historia" });
  }
  if (file.size > MAX_UPLOAD_BYTES) throw new HTTPException(413, { message: "La foto pesa demasiado" });

  const idempotencyKey = messageKey(c.req.header("Idempotency-Key"));
  const now = new Date();

  if (idempotencyKey) {
    const [existing] = await db.select().from(story)
      .where(and(eq(story.authorId, me.id), eq(story.idempotencyKey, idempotencyKey)));
    if (existing) {
      if (existing.hiddenAt) throw new HTTPException(409, { message: "Esa historia ya no está disponible" });
      if (!storyIsGone(existing, now.getTime())) return c.json({ story: storyOut(existing) });
      // Vencida: se libera la clave para que el reintento pueda publicar de nuevo.
      await db.delete(story).where(eq(story.id, existing.id));
      await deleteImageUnlessEvidence(existing.key);
    }
  }

  // Control rápido, sin bloquear: si ya está lleno, no vale la pena procesar la imagen.
  const [{ n: active }] = await db.select({ n: sql<number>`count(*)::int` }).from(story)
    .where(and(eq(story.authorId, me.id), gt(story.expiresAt, now), isNull(story.hiddenAt)));
  if (active >= MAX_ACTIVE_STORIES) {
    throw new HTTPException(429, { message: `Podés tener hasta ${MAX_ACTIVE_STORIES} historias activas. Esperá a que venza alguna.` });
  }

  const bytes = await file.arrayBuffer();
  // Antes de guardarla, que le borra los metadatos. `ai` lo manda la web si convirtió la foto (HEIC a JPG).
  const storyAi = await aiOriginOf(bytes, form.ai);
  let key: string;
  try {
    key = await saveImage(bytes);
  } catch {
    throw new HTTPException(400, { message: "No pudimos leer esa imagen" });
  }

  let result: { row: Story; created: boolean };
  // Si en la carrera encontramos una historia vencida con la misma clave, se borra su fila y su archivo queda libre.
  let replacedKey: string | null = null;
  try {
    result = await db.transaction(async (tx) => {
      // Bloqueo por persona: dos publicaciones a la vez no pueden pasar el cupo de historias activas.
      await tx.select({ id: profile.userId }).from(profile).where(eq(profile.userId, me.id)).for("update");
      if (idempotencyKey) {
        const [existing] = await tx.select().from(story)
          .where(and(eq(story.authorId, me.id), eq(story.idempotencyKey, idempotencyKey)));
        if (existing) {
          if (existing.hiddenAt) throw new HTTPException(409, { message: "Esa historia ya no está disponible" });
          if (!storyIsGone(existing, now.getTime())) return { row: existing, created: false };
          await tx.delete(story).where(eq(story.id, existing.id));
          replacedKey = existing.key;
        }
      }
      const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(story)
        .where(and(eq(story.authorId, me.id), gt(story.expiresAt, now), isNull(story.hiddenAt)));
      if (n >= MAX_ACTIVE_STORIES) {
        throw new HTTPException(429, { message: `Podés tener hasta ${MAX_ACTIVE_STORIES} historias activas. Esperá a que venza alguna.` });
      }
      const [inserted] = await tx.insert(story).values({
        id: newId(),
        authorId: me.id,
        key,
        idempotencyKey,
        ai: storyAi,
        expiresAt: new Date(now.getTime() + STORY_TTL_MS),
      }).onConflictDoNothing({ target: [story.authorId, story.idempotencyKey] }).returning();
      if (inserted) return { row: inserted, created: true };
      // Perdió la carrera contra sí misma con la misma clave: devuelve la que ya quedó.
      if (idempotencyKey) {
        const [existing] = await tx.select().from(story)
          .where(and(eq(story.authorId, me.id), eq(story.idempotencyKey, idempotencyKey)));
        if (existing && !existing.hiddenAt) return { row: existing, created: false };
      }
      throw new HTTPException(409, { message: "No pudimos publicar la historia. Probá de nuevo." });
    });
  } catch (error) {
    await deleteFileDurably(key, "historia no publicada");
    throw error;
  }
  // Si otra pestaña ganó con la misma clave, el archivo nuevo no se usa.
  if (!result.created) await deleteFileDurably(key, "historia duplicada");
  if (replacedKey) await deleteImageUnlessEvidence(replacedKey);
  return c.json({ story: storyOut(result.row) });
});

/** El feed de historias vigentes, agrupado por persona. Las propias van primero. */
storyRoutes.get("/stories", async (c) => {
  const me = c.get("user");
  const now = new Date();
  c.header("Cache-Control", "no-store");

  const beforeRaw = c.req.query("before");
  const before = beforeRaw ? new Date(beforeRaw) : null;
  if (before && Number.isNaN(before.getTime())) throw new HTTPException(400, { message: "Fecha inválida" });

  // Una fila por autora, ordenada por la historia más nueva. Después se filtran bloqueos y cuentas ocultas en memoria,
  // como en la grilla de Gente (ver routes/nearby.ts).
  const latest = sql<Date>`max(${story.createdAt})`;
  function authorBatch(cursor: Date | null) {
    const query = db.select({ authorId: story.authorId, latest })
      .from(story)
      .innerJoin(profile, eq(profile.userId, story.authorId))
      .where(and(
        gt(story.expiresAt, now),
        isNull(story.hiddenAt),
        ne(story.authorId, me.id),
        eq(profile.incognito, false),
        not(activeSuspension()),
      ))
      .groupBy(story.authorId);
    return (cursor ? query.having(lt(latest, cursor)) : query).orderBy(desc(latest)).limit(STORY_AUTHOR_SCAN);
  }
  const [ownRows, hidden] = await Promise.all([
    db.select().from(story)
      .where(and(eq(story.authorId, me.id), gt(story.expiresAt, now), isNull(story.hiddenAt)))
      .orderBy(asc(story.createdAt), asc(story.id)),
    hiddenStoryAuthors(me.id),
  ]);

  // Se escanea en tandas: si las primeras 50 autoras están bloqueadas u ocultas, igual se llega a las visibles.
  const visible: { authorId: string; latest: Date }[] = [];
  let scan = before;
  let exhausted = false;
  while (visible.length < STORY_AUTHOR_PAGE_SIZE && !exhausted) {
    const batch = await authorBatch(scan);
    if (!batch.length) {
      exhausted = true;
      break;
    }
    visible.push(...batch.filter((row) => !hidden.has(row.authorId)));
    if (batch.length < STORY_AUTHOR_SCAN) exhausted = true;
    scan = batch[batch.length - 1]!.latest;
  }
  const page = visible.slice(0, STORY_AUTHOR_PAGE_SIZE);
  const ids = page.map((row) => row.authorId);

  const authorIds = ownRows.length ? [...ids, me.id] : ids;
  const [rows, authors] = await Promise.all([
    ids.length
      ? db.select().from(story)
          .where(and(inArray(story.authorId, ids), gt(story.expiresAt, now), isNull(story.hiddenAt)))
          .orderBy(asc(story.createdAt), asc(story.id))
      : Promise.resolve([] as Story[]),
    authorsFor(authorIds),
  ]);

  const byAuthor = new Map<string, Story[]>();
  for (const row of rows) {
    const list = byAuthor.get(row.authorId) ?? [];
    list.push(row);
    byAuthor.set(row.authorId, list);
  }

  const people: StoryPerson[] = [];
  const own = ownRows.length ? authors.get(me.id) : undefined;
  if (own) {
    const stories = ownRows.filter((row) => !storyIsGone(row, now.getTime())).map(storyOut);
    if (stories.length) people.push({ ...own, mine: true, stories });
  }
  for (const row of page) {
    const author = authors.get(row.authorId);
    if (!author) continue;
    const stories = (byAuthor.get(row.authorId) ?? [])
      .filter((s) => !storyIsGone(s, now.getTime()))
      .map(storyOut);
    if (stories.length) people.push({ ...author, stories });
  }

  // Hay más si la página quedó llena o si todavía no se terminó de escanear a todas las autoras.
  const nextCursor = page.length && (visible.length > STORY_AUTHOR_PAGE_SIZE || !exhausted)
    ? page[page.length - 1]!.latest.toISOString()
    : null;

  return c.json({ people, nextCursor });
});

/** La foto de una historia. Solo para quien puede verla y siempre sin caché. */
storyRoutes.get("/stories/:id/photo", async (c) => {
  c.header("Cache-Control", "no-store");
  const viewer = c.get("user").id;
  const id = c.req.param("id");
  const [row] = await db.select().from(story).where(eq(story.id, id));
  if (!row || !(await canViewStory(viewer, row))) return c.notFound();

  const image = await readImage(row.key, c.req.query("s") === "thumb" ? "thumb" : undefined);
  if (!image) return c.notFound();
  // La historia puede vencerse o borrarse mientras se lee el archivo. Se vuelve a comprobar antes de responder.
  const [current] = await db.select().from(story).where(eq(story.id, id));
  if (!current || current.key !== row.key || !(await canViewStory(viewer, current))) return c.notFound();

  // A quien no la publicó le llega con su nombre escrito (ver viewerMark.ts). Las miniaturas van sin marca para que
  // la grilla cargue rápido; la foto completa siempre sale marcada.
  const body = row.authorId === viewer || c.req.query("s") === "thumb"
    ? image
    : await burnViewerMark(image, await viewerLabel(viewer));
  return c.body(new Uint8Array(body), 200, { "Content-Type": "image/webp", "Cache-Control": "no-store" });
});

/** Borra una historia propia. */
storyRoutes.delete("/stories/:id", async (c) => {
  const me = c.get("user").id;
  const id = c.req.param("id");
  const [row] = await db.select().from(story).where(eq(story.id, id));
  if (!row || row.authorId !== me) return c.notFound();
  await db.delete(story).where(eq(story.id, id));
  // Si la reportaron, el archivo queda como prueba para moderación (ver moderation.ts).
  await deleteImageUnlessEvidence(row.key);
  return c.json({ ok: true });
});
