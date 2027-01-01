import { and, asc, desc, eq, gt, inArray, isNull, ne, not, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { aiOriginOf } from "../aiOrigin.js";
import { db, schema } from "../db/index.js";
import { MESSAGE_REACTIONS, NEW_YEAR_REACTIONS } from "../db/schema.js";
import { currentLocation } from "../geo.js";
import { authorsFor, messageKey, newId, requireProfile, requireUser, type AppEnv } from "../lib.js";
import { MAX_UPLOAD_BYTES, readImage, saveImage } from "../storage.js";
import { deleteImageUnlessEvidence } from "../moderation.js";
import { deleteFileDurably } from "../deletions.js";
import { activeSuspension } from "../suspensionStatus.js";
import { limit } from "../ratelimit.js";
import { contentType } from "../fileType.js";
import { heldLabel, markedPhoto } from "../markedPhotos.js";
import { viewerLabel } from "../viewerLabel.js";
import {
  canViewStory, checkedStories, hiddenStoryAuthors, MAX_ACTIVE_STORIES, nearestFirst, STORY_AUTHOR_CANDIDATES,
  STORY_AUTHOR_PAGE_SIZE, STORY_TTL_MS, storyIsChecked, storyIsGone, storyOut, type Story, type StoryOut, type StoryPerson,
} from "../stories.js";

const { story, storyReaction, profile } = schema;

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
    key = await saveImage(bytes, "jpeg");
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

/** Dónde quedó el feed: la última persona mostrada y su lugar en la lista, por si justo dejó de estar. */
type Cursor = { index: number; authorId: string };
const writeCursor = (at: Cursor) => `${at.index}_${at.authorId}`;

function readCursor(raw: string | undefined): Cursor | null {
  if (!raw) return null;
  const match = /^(\d{1,6})_(.+)$/.exec(raw);
  if (!match) throw new HTTPException(400, { message: "No pudimos cargar más historias. Actualizá la lista." });
  return { index: Number(match[1]), authorId: match[2]! };
}

/** Cuántas personas reaccionaron a cada historia propia, sin contar a quienes no se le muestran a su autora. */
async function reactionCounts(ids: string[], hidden: Set<string>) {
  const counts = new Map<string, number>();
  if (!ids.length) return counts;
  const rows = await db.select({ storyId: storyReaction.storyId, userId: storyReaction.userId }).from(storyReaction)
    .innerJoin(profile, eq(profile.userId, storyReaction.userId))
    .where(and(inArray(storyReaction.storyId, ids), not(activeSuspension())));
  for (const r of rows) if (!hidden.has(r.userId)) counts.set(r.storyId, (counts.get(r.storyId) ?? 0) + 1);
  return counts;
}

/** Con qué reaccionó una persona a cada una de estas historias. */
async function reactionsBy(userId: string, ids: string[]) {
  if (!ids.length) return new Map<string, string>();
  const rows = await db.select().from(storyReaction)
    .where(and(eq(storyReaction.userId, userId), inArray(storyReaction.storyId, ids)));
  return new Map(rows.map((r) => [r.storyId, r.kind]));
}

/** Las historias vigentes de quien pregunta, también las que el modelo todavía no revisó. */
const ownStories = (me: string, now: Date) => db.select().from(story)
  .where(and(eq(story.authorId, me), gt(story.expiresAt, now), isNull(story.hiddenAt)))
  .orderBy(asc(story.createdAt), asc(story.id));

const ownStoryOut = (row: Story): StoryOut => ({ ...storyOut(row), ...(!storyIsChecked(row) && { checking: true as const }) });

/**
 * Solo las propias, sin contar reacciones. La web la repite mientras espera que se revise una foto (ver
 * useOwnStoryCheck.ts), así que tiene que ser liviana: pedir el feed entero cada vez cargaba la base si el modelo se caía.
 */
storyRoutes.get("/stories/mine", async (c) => {
  c.header("Cache-Control", "no-store");
  return c.json({ stories: (await ownStories(c.get("user").id, new Date())).map(ownStoryOut) });
});

/** El feed de historias vigentes, agrupado por persona. Las propias van primero, y después las de gente más cercana. */
storyRoutes.get("/stories", async (c) => {
  const me = c.get("user");
  await limit(me.id, "stories");
  const now = new Date();
  c.header("Cache-Control", "no-store");

  const after = readCursor(c.req.query("after"));
  const viewer = c.get("profile")!;

  // Con ubicación se traen las más cercanas, por si alguna vez hay más autoras que el tope. Es una cuenta aproximada
  // (plana, por celda) que solo elige quiénes entran; el orden exacto lo hace nearestFirst. Igual que en Gente.
  const proximity = viewer.showDistance && viewer.cellLat != null && viewer.cellLng != null
    ? [sql`(case when ${profile.showDistance} and ${currentLocation("profile")} then power(${profile.cellLat} - ${viewer.cellLat}, 2)
        + power((${profile.cellLng} - ${viewer.cellLng}) * ${Math.cos((viewer.cellLat * Math.PI) / 180)}, 2) end) asc nulls last`]
    : [];
  const latest = sql`max(${story.createdAt})`;
  const [ownRows, hidden, candidates] = await Promise.all([
    ownStories(me.id, now),
    hiddenStoryAuthors(me.id),
    // Una fila por autora. La fecha va como texto con microsegundos: un Date los pierde.
    db.select({
      authorId: story.authorId,
      latest: sql<string>`to_char(${latest} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      cellLat: profile.cellLat, cellLng: profile.cellLng, showDistance: profile.showDistance,
      locationUpdatedAt: profile.locationUpdatedAt, lastSeenAt: profile.lastSeenAt,
    })
      .from(story)
      .innerJoin(profile, eq(profile.userId, story.authorId))
      .where(and(
        gt(story.expiresAt, now),
        isNull(story.hiddenAt),
        checkedStories,
        ne(story.authorId, me.id),
        eq(profile.incognito, false),
        not(activeSuspension()),
      ))
      .groupBy(story.authorId, profile.userId)
      .orderBy(...proximity, desc(latest))
      .limit(STORY_AUTHOR_CANDIDATES),
  ]);

  // Bloqueos y cuentas ocultas se filtran en memoria, como en Gente
  const order = nearestFirst(viewer, candidates.filter((row) => !hidden.has(row.authorId)));
  const found = after ? order.indexOf(after.authorId) : -1;
  // Si la última persona mostrada ya no está (venció, se borró o la bloquearon), su lugar lo ocupa la siguiente
  const start = found >= 0 ? found + 1 : after?.index ?? 0;
  const ids = order.slice(start, start + STORY_AUTHOR_PAGE_SIZE);
  const end = start + ids.length;

  const authorIds = ownRows.length ? [...ids, me.id] : ids;
  const [rows, authors, counts] = await Promise.all([
    ids.length
      ? db.select().from(story)
          .where(and(inArray(story.authorId, ids), gt(story.expiresAt, now), isNull(story.hiddenAt), checkedStories))
          .orderBy(asc(story.createdAt), asc(story.id))
      : Promise.resolve([] as Story[]),
    authorsFor(authorIds),
    reactionCounts(ownRows.map((row) => row.id), hidden),
  ]);
  const myReactions = await reactionsBy(me.id, rows.map((row) => row.id));

  const byAuthor = new Map<string, Story[]>();
  for (const row of rows) {
    const list = byAuthor.get(row.authorId) ?? [];
    list.push(row);
    byAuthor.set(row.authorId, list);
  }

  const people: StoryPerson[] = [];
  const own = ownRows.length ? authors.get(me.id) : undefined;
  if (own) {
    const stories = ownRows.filter((row) => !storyIsGone(row, now.getTime()))
      .map((row) => ({ ...ownStoryOut(row), reactions: counts.get(row.id) ?? 0 }));
    if (stories.length) people.push({ ...own, mine: true, stories });
  }
  for (const id of ids) {
    const author = authors.get(id);
    if (!author) continue;
    const stories = (byAuthor.get(id) ?? [])
      .filter((s) => !storyIsGone(s, now.getTime()))
      .map((s) => ({ ...storyOut(s), ...(myReactions.has(s.id) && { myReaction: myReactions.get(s.id) }) }));
    if (stories.length) people.push({ ...author, stories });
  }

  const nextCursor = ids.length && end < order.length ? writeCursor({ index: end - 1, authorId: ids.at(-1)! }) : null;

  return c.json({ people, nextCursor });
});

/** La foto de una historia. Solo para quien puede verla y siempre sin caché. */
storyRoutes.get("/stories/:id/photo", async (c) => {
  c.header("Cache-Control", "no-store");
  const viewer = c.get("user").id;
  const id = c.req.param("id");
  const [row] = await db.select().from(story).where(eq(story.id, id));
  if (!row || !(await canViewStory(viewer, row))) return c.notFound();

  const variant = c.req.query("s") === "thumb" ? "thumb" : undefined;
  const read = () => readImage(row.key, variant);
  // A quien no la publicó le llega con su nombre escrito (ver viewerMark.ts). Las miniaturas van sin marca para que
  // la grilla cargue rápido; la foto completa siempre sale marcada. Como desaparece, la copia marcada no se guarda.
  // Por eso sale en JPEG: se marca en cada vista, y así lleva cerca de la mitad de procesador.
  const marked = row.authorId !== viewer && variant !== "thumb";
  const body = marked
    ? await markedPhoto({ fileKey: row.key, label: await heldLabel(viewer, viewerLabel), format: "jpeg", keep: false, read })
    : await read();
  if (!body) return c.notFound();
  // La historia puede vencerse o borrarse mientras se lee y se marca. Se vuelve a comprobar antes de responder.
  const [current] = await db.select().from(story).where(eq(story.id, id));
  if (!current || current.key !== row.key || !(await canViewStory(viewer, current))) return c.notFound();

  return c.body(new Uint8Array(body), 200, { "Content-Type": marked ? "image/jpeg" : variant ? "image/webp" : contentType(row.key), "Cache-Control": "no-store" });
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

/** Poner, cambiar o sacar (`kind: null`) mi reacción a la historia de otra persona. No manda ningún aviso. */
storyRoutes.put("/stories/:id/reaction", async (c) => {
  const me = c.get("user").id;
  const id = c.req.param("id");
  const r = z.object({ kind: z.enum([...MESSAGE_REACTIONS, ...NEW_YEAR_REACTIONS]).nullable() }).safeParse(await c.req.json().catch(() => ({})));
  if (!r.success) throw new HTTPException(400, { message: "Reacción inválida" });
  await limit(me, "storyReaction");
  const { kind } = r.data;
  const [row] = await db.select().from(story).where(eq(story.id, id));
  if (!row || !(await canViewStory(me, row))) throw new HTTPException(404, { message: "Esa historia ya no está" });
  if (row.authorId === me) throw new HTTPException(400, { message: "No podés reaccionar a tu propia historia" });
  if (!kind) {
    await db.delete(storyReaction).where(and(eq(storyReaction.storyId, id), eq(storyReaction.userId, me)));
    return c.json({ kind });
  }
  await db.transaction(async (tx) => {
    // Con la fila tomada, la historia no puede borrarse justo antes de guardar la reacción.
    const [still] = await tx.select({ id: story.id }).from(story).where(eq(story.id, id)).for("key share");
    if (!still) throw new HTTPException(404, { message: "Esa historia ya no está" });
    await tx.insert(storyReaction).values({ storyId: id, userId: me, kind })
      .onConflictDoUpdate({ target: [storyReaction.storyId, storyReaction.userId], set: { kind, createdAt: new Date() } });
  });
  return c.json({ kind });
});

/** Quiénes reaccionaron a una historia mía, de lo más nuevo a lo más viejo. Nadie más puede verlo. */
storyRoutes.get("/stories/:id/reactions", async (c) => {
  c.header("Cache-Control", "no-store");
  const me = c.get("user").id;
  const id = c.req.param("id");
  const [row] = await db.select().from(story).where(eq(story.id, id));
  if (!row || row.authorId !== me || storyIsGone(row)) return c.notFound();
  const [rows, hidden] = await Promise.all([
    db.select({ userId: storyReaction.userId, kind: storyReaction.kind }).from(storyReaction)
      .innerJoin(profile, eq(profile.userId, storyReaction.userId))
      .where(and(eq(storyReaction.storyId, id), not(activeSuspension())))
      .orderBy(desc(storyReaction.createdAt), desc(storyReaction.userId)),
    hiddenStoryAuthors(me),
  ]);
  const shown = rows.filter((r) => !hidden.has(r.userId)).slice(0, 200);
  const authors = await authorsFor(shown.map((r) => r.userId));
  return c.json({ people: shown.flatMap((r) => {
    const author = authors.get(r.userId);
    return author ? [{ ...author, kind: r.kind }] : [];
  }) });
});
