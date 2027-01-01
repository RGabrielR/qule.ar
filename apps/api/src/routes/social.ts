import { REPORT_DETAILS_MAX, reportDetailsMin, isMinorReason } from "@mortero/shared/reports";
import { isSuspended } from "../suspensionStatus.js";
import { DM_EVENTS, INBOX_LIMIT, READ_RECEIPT_LIMIT, type DmReadReceipt, type DmSettingsChange } from "@mortero/shared/realtime";
import { and, asc, desc, eq, gte, inArray, isNull, lt, ne, notExists, or, sql, type SQLWrapper } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { aiOriginOf, aiOut, type AiOrigin } from "../aiOrigin.js";
import { db, schema } from "../db/index.js";
import {
  ageFrom, authorsFor, blurFor, canOpenLinks, messageKey, imageUrl, isBlocked, isUnavailable, mediaOut, newId, reactionsFor, requireProfile, requireUser, serializeDm, thumbUrl, type AppEnv, type ReactionSummary,
} from "../lib.js";
import { emitToGroupRoom, emitToUser, isOnline } from "../realtime.js";
import { canSeeMessage } from "../groupHistory.js";
import { currentCell, distanceLabel, visibleKm } from "../geo.js";
import { InvalidImageError, MAX_UPLOAD_BYTES, reportCapturesEnabled, saveImage, saveReportCapture } from "../storage.js";
import { deleteFileDurably } from "../deletions.js";
import { albumAccess, markAlbumNoticesRevoked, recordView } from "./premium.js";
import { myRecentToque } from "./toques.js";
import { pushDm } from "../push.js";
import { EXPIRING_GRACE_MS, EXPIRING_SECONDS } from "../expiring.js";
import { holdMinorSuspensions } from "../expireSuspensions.js";
import { autoHiddenGroups, deleteImageUnlessEvidence, isUrgent, notifyModeratorsUrgent, REPORT_REASONS } from "../moderation.js";
import { isResting } from "../openEntry.js";
import { canViewStory, storyQuotes } from "../stories.js";
import { reportGroupAttachment } from "../groupAttachments.js";
import { limit } from "../ratelimit.js";
import { blockedPage, blocksQuerySchema } from "../blocks.js";
import { chatPeopleMatching, parseNearbyFilters } from "./nearby.js";
import { isMutedReporter, REPORT_SPAM_TARGETS, reportSpamStatus } from "../reportSpam.js";
import { notifyStaff } from "../staff.js";
import { warnIfReachingAutoSuspend } from "../autoSuspend.js";
import { pollReportText } from "../polls.js";
import { ownedGroups } from "../ownedGroups.js";
import { activeParaYa, paraYaKeys } from "../paraYa.js";

const { profile, photo, block, report, conversation, conversationSettings, directMessage } = schema;

export const socialRoutes = new Hono<AppEnv>();
for (const p of ["/users/*", "/conversations", "/conversations/*", "/blocks", "/blocks/*", "/reports"]) {
  socialRoutes.use(p, requireUser, requireProfile);
}

// ---------- Perfiles de otras personas ----------

/**
 * "Esta foto debería estar tapada": quien tiene tapadas las fotos explícitas ve una que el modelo no marcó y avisa.
 * Moderación la revisa en Fotos tapadas (status=flagged); si decide que sí, queda tapada para todos los que eligieron
 * taparlas, y la decisión sirve para calibrar el modelo (ver explicit/calibration.ts). No es un reporte: no suma
 * en el historial de nadie. Si moderación ya decidió sobre esa foto, el aviso queda anotado pero no la vuelve a abrir.
 */
socialRoutes.post("/users/:id/photos/:photoId/explicit-flag", async (c) => {
  const me = c.get("user");
  const owner = c.req.param("id");
  if (owner === me.id) throw new HTTPException(400, { message: "Es tu foto" });
  // Avisa quien eligió tapar las fotos explícitas: es a quien le tendría que haber llegado tapada
  if (!c.get("profile")?.hideExplicit) throw new HTTPException(403, { message: "Para avisar, prendé \"Tapar fotos explícitas\" en Configuración" });
  if (await isBlocked(me.id, owner)) return c.notFound();
  const [p] = await db.select({ id: photo.id, explicit: photo.explicit, reviewedAt: photo.explicitReviewedAt }).from(photo)
    .where(and(eq(photo.id, c.req.param("photoId")), eq(photo.userId, owner), eq(photo.isPrivate, false), eq(photo.kind, "photo")));
  if (!p) return c.notFound();
  await limit(me.id, "explicitFlag");
  // Si ya está tapada o moderación ya decidió, no se guarda nada: el aviso no cambiaría nada (datos mínimos)
  if (p.explicit || p.reviewedAt) return c.json({ ok: true });
  const [added] = await db.insert(schema.explicitFlag).values({ photoId: p.id, userId: me.id })
    .onConflictDoNothing().returning({ photoId: schema.explicitFlag.photoId });
  if (added) {
    await db.update(photo).set({ explicitFlaggedAt: new Date() })
      .where(and(eq(photo.id, p.id), isNull(photo.explicitFlaggedAt), isNull(photo.explicitReviewedAt)));
  }
  return c.json({ ok: true });
});

const COMMON_GROUPS_MAX = 30;

/**
 * Los grupos en los que están las dos personas. No cuenta nada nuevo: quien es parte de un grupo ya ve la lista de
 * integrantes. Quedan afuera General, porque ahí está todo el mundo, y los que tampoco aparecen al explorar grupos: los
 * dados de baja, los ocultos por precaución y "Nadie brinda solo" mientras descansa.
 */
async function groupsInCommon(a: string, b: string) {
  const { group, groupMember } = schema;
  const theirs = alias(groupMember, "theirs");
  const rows = await db.select({ id: group.id, name: group.name, photoKey: group.photoKey, photoExplicit: group.photoExplicit })
    .from(groupMember)
    .innerJoin(theirs, and(eq(theirs.groupId, groupMember.groupId), eq(theirs.userId, b)))
    .innerJoin(group, eq(group.id, groupMember.groupId))
    .where(and(eq(groupMember.userId, a), eq(group.isGeneral, false), isNull(group.removedAt)))
    .orderBy(asc(group.name), asc(group.id))
    .limit(COMMON_GROUPS_MAX);
  if (!rows.length) return [];
  const hidden = await autoHiddenGroups();
  return rows.filter((g) => !hidden.has(g.id) && !isResting(g.id))
    .map((g) => ({ id: g.id, name: g.name, photo: thumbUrl(g.photoKey), ...(g.photoExplicit ? { photoExplicit: true } : {}) }));
}

socialRoutes.get("/users/:id", async (c) => {
  const me = c.get("user");
  const id = c.req.param("id");
  if (id !== me.id && (await isBlocked(me.id, id))) return c.notFound();
  const [p] = await db.select().from(profile).where(eq(profile.userId, id));
  if (!p || (isSuspended(p) && id !== me.id)) return c.notFound();
  const allPhotos = await db.select().from(photo).where(eq(photo.userId, id)).orderBy(asc(photo.position));
  const photos = allPhotos.filter((x) => !x.isPrivate);
  const privatePhotos = allPhotos.filter((x) => x.isPrivate);
  // Qué álbumes puedo ver y hasta cuándo (null = sin límite). Cada álbum se comparte por separado.
  const albums = privatePhotos.length > 0 ? await db.select().from(schema.album).where(eq(schema.album.userId, id)).orderBy(asc(schema.album.position), asc(schema.album.createdAt)) : [];
  const access = id === me.id ? new Map(albums.map((a) => [a.id, null])) : privatePhotos.length > 0 ? await albumAccess(id, me.id) : new Map<string, Date | null>();
  const visibleAlbums = albums.flatMap((a) => {
    if (!access.has(a.id)) return [];
    const items = privatePhotos.filter((x) => x.albumId === a.id);
    if (!items.length) return [];
    const until = access.get(a.id) ?? null;
    return [{ id: a.id, name: a.name, count: items.length, videos: items.filter((x) => x.kind === "video").length, items: items.map(mediaOut), expiresAt: until ? until.toISOString() : null }];
  });
  // Lista explícita de campos públicos: nunca la fecha de nacimiento ni la celda de ubicación
  const mine = c.get("profile")!;
  await recordView(me.id, mine.incognito, id);
  const km = id === me.id ? null : visibleKm(mine, currentCell(p));
  // En incógnito no se muestra si estás en línea
  const on = !p.incognito && isOnline(id);
  const [fav] = await db.select().from(schema.favorite)
    .where(and(eq(schema.favorite.userId, me.id), eq(schema.favorite.favoriteId, id)));
  // Qué álbumes míos le compartí y hasta cuándo
  const myGrants = id === me.id ? new Map<string, Date | null>() : await albumAccess(me.id, id);
  return c.json({
    id,
    displayName: p.displayName,
    age: p.showAge ? ageFrom(p.birthdate) : null,
    about: p.about,
    instagramUsername: p.instagramUsername,
    xUsername: p.xUsername,
    heightCm: p.heightCm,
    weightKg: p.weightKg,
    bodyType: p.bodyType,
    position: p.position,
    tribes: p.tribes,
    lookingFor: p.lookingFor,
    kinks: p.kinks,
    relationship: p.relationship,
    pronouns: p.pronouns,
    zodiacSign: p.zodiacSign,
    hasPlace: p.hasPlace,
    hivStatus: p.hivStatus,
    lastTested: p.lastTested,
    photos: photos.map((x) => imageUrl(x.key)),
    // Para avisar que una foto debería estar tapada (ver POST /users/:id/photos/:photoId/explicit-flag)
    photoIds: photos.map((x) => x.id),
    // Cuáles se ven borrosas, en el mismo orden (si eligió tapar las fotos explícitas; las propias nunca)
    photosBlur: photos.map((x) => blurFor(mine, id, x.explicit)),
    // Para cada foto de `photos`, si está hecha con IA ("generated", "edited" o null)
    photosAi: photos.map((x) => aiOut(x.ai)),
    isMe: id === me.id,
    online: on,
    recent: !p.incognito && (on || Date.now() - p.lastSeenAt.getTime() < 15 * 60_000),
    favorite: Boolean(fav),
    // Tu nota privada sobre esta persona, si es favorita (nadie más la ve)
    favoriteNote: fav?.note ?? null,
    // Álbumes privados: cuántas fotos y videos hay en total y, de los que te compartieron, el contenido y hasta cuándo
    // los ves. Los nombres de los álbumes que no te compartieron no se muestran.
    // items junta lo de todos los álbumes que ves (null si no ves ninguno); expiresAt es el del primero.
    privateAlbum: privatePhotos.length
      ? {
          count: privatePhotos.length,
          videos: privatePhotos.filter((x) => x.kind === "video").length,
          items: visibleAlbums.length ? visibleAlbums.flatMap((a) => a.items) : null,
          expiresAt: visibleAlbums[0]?.expiresAt ?? null,
          albums: visibleAlbums,
        }
      : null,
    iSharedAlbum: myGrants.size > 0,
    // Qué álbumes míos le compartí y hasta cuándo (expiresAt null = sin límite)
    myShares: [...myGrants].map(([albumId, until]) => ({ albumId, expiresAt: until ? until.toISOString() : null })),
    // El último toque que le mandé, si fue hace menos de 12 horas
    myToque: id === me.id ? null : await myRecentToque(me.id, id),
    sharedUntil: [...myGrants.values()].find((x) => x)?.toISOString() ?? null,
    distance: km != null ? distanceLabel(km) : null,
    commonGroups: id === me.id ? [] : await groupsInCommon(me.id, id),
    // Los grupos de los que es dueño, solo si eligió mostrarlos
    groups: p.showGroups ? await ownedGroups(id) : [],
    // Si ahora está en "para ya": hasta cuándo, el texto y las fotos
    paraYa: (await activeParaYa([id], { own: id === me.id })).get(id) ?? null,
  });
});

// ---------- Mensajes privados ----------

const pair = (a: string, b: string) => (a < b ? { userA: a, userB: b } : { userA: b, userB: a });

async function myConversation(convId: string, userId: string) {
  const [conv] = await db.select().from(conversation).where(eq(conversation.id, convId));
  if (!conv || (conv.userA !== userId && conv.userB !== userId)) {
    throw new HTTPException(404, { message: "Conversación no encontrada" });
  }
  return { conv, otherId: conv.userA === userId ? conv.userB : conv.userA };
}

function senderKey(message: typeof directMessage.$inferSelect, viewerId: string) {
  return viewerId === message.senderId ? { idempotencyKey: message.idempotencyKey } : {};
}

type DmReply = { id: string; authorName: string | null; body: string | null };

/** Texto corto para mostrar dentro de una cita. */
function replyPreview(m: typeof directMessage.$inferSelect): string | null {
  const body = m.body?.trim().slice(0, 160) || null;
  if (m.kind.startsWith("album")) return body ? `Álbum privado · ${body}` : "Álbum privado";
  if (m.expiring) return body ? `Foto temporal · ${body}` : "Foto temporal";
  if (m.kind === "photo" || m.photoKey) return body ?? "Foto";
  return body;
}

/** Serializa una tanda de mensajes resolviendo las citas en lote. */
async function serializeDms(
  rows: (typeof directMessage.$inferSelect)[],
  reactions: Map<string, ReactionSummary[]> = new Map(),
) {
  const replyIds = [...new Set(rows.map((m) => m.replyToId).filter((x): x is string => Boolean(x)))];
  const quoted = replyIds.length
    ? await db.select().from(directMessage).where(inArray(directMessage.id, replyIds))
    : [];
  const quotedById = new Map(quoted.map((m) => [m.id, m]));
  const authors = quoted.length ? await authorsFor(quoted.map((m) => m.senderId)) : null;
  const stories = await storyQuotes(rows.map((m) => m.storyId).filter((x): x is string => Boolean(x)));
  return rows.map((m) => {
    let replyTo: DmReply | null = null;
    if (m.replyToId) {
      const q = quotedById.get(m.replyToId);
      replyTo = q && q.conversationId === m.conversationId
        ? { id: q.id, authorName: authors?.get(q.senderId)?.name ?? "Cuenta borrada", body: replyPreview(q) }
        : { id: m.replyToId, authorName: null, body: null };
    }
    return serializeDm(m, reactions.get(m.id), undefined, replyTo, m.storyId ? stories.get(m.storyId) : null);
  });
}

/** Valida que el mensaje citado exista en la misma conversación. */
async function replyToIdFor(replyToId: string | undefined, conversationId: string) {
  if (!replyToId) return null;
  const [orig] = await db
    .select({ id: directMessage.id })
    .from(directMessage)
    .where(and(eq(directMessage.id, replyToId), eq(directMessage.conversationId, conversationId)))
    .limit(1);
  if (!orig) throw new HTTPException(400, { message: "Ese mensaje ya no está" });
  return orig.id;
}

/** Valida que la historia que se responde sea de la otra persona de la charla y que quien escribe pueda verla. */
async function storyIdFor(storyId: string | undefined, meId: string, otherId: string) {
  if (!storyId) return null;
  const [s] = await db.select().from(schema.story).where(eq(schema.story.id, storyId));
  if (!s || s.authorId !== otherId || !(await canViewStory(meId, s))) {
    throw new HTTPException(400, { message: "Esa historia ya no está" });
  }
  return s.id;
}

function settingsFor(userId: string, conversationId: string | SQLWrapper) {
  return and(eq(conversationSettings.userId, userId), eq(conversationSettings.conversationId, conversationId));
}

function visibleDm(userId: string, message: { conversationId: SQLWrapper; createdAt: SQLWrapper } = directMessage) {
  return notExists(db.select({ visible: sql`1` }).from(conversationSettings).where(and(
    settingsFor(userId, message.conversationId),
    gte(conversationSettings.clearedAt, message.createdAt),
  )));
}

/** El acceso vigente determina el estado visible. Consultarlo nunca modifica el aviso. */
async function albumNoticeStates(
  meId: string,
  rows: { message: typeof directMessage.$inferSelect; otherId: string }[],
) {
  const states = new Map<string, { kind: string; albumId: string | null; expiresAt?: string | null }>();
  const notices = rows.filter(({ message }) => message.kind === "album" || message.kind === "album_expired");
  if (!notices.length) return states;

  const peers = [...new Set(notices.map(({ otherId }) => otherId))];
  const legacyOwners = [...new Set(notices.filter(({ message }) => message.albumId == null).map(({ message }) => message.senderId))];
  const [grants, albums] = await Promise.all([
    db.select().from(schema.albumGrant).where(or(
      and(eq(schema.albumGrant.ownerId, meId), inArray(schema.albumGrant.granteeId, peers)),
      and(inArray(schema.albumGrant.ownerId, peers), eq(schema.albumGrant.granteeId, meId)),
    )),
    legacyOwners.length
      ? db.select({ id: schema.album.id, ownerId: schema.album.userId }).from(schema.album).where(inArray(schema.album.userId, legacyOwners))
      : [],
  ]);
  const byGrant = new Map(grants.map((g) => [JSON.stringify([g.albumId, g.ownerId, g.granteeId]), g]));
  const byOwner = new Map<string, string[]>();
  for (const a of albums) {
    const ids = byOwner.get(a.ownerId) ?? [];
    ids.push(a.id);
    byOwner.set(a.ownerId, ids);
  }
  const now = new Date();
  for (const { message, otherId } of notices) {
    const candidates = byOwner.get(message.senderId) ?? [];
    if (message.albumId == null && candidates.length > 1) continue;
    const albumId = message.albumId ?? candidates[0] ?? null;
    const granteeId = message.senderId === meId ? otherId : meId;
    const grant = byGrant.get(JSON.stringify([albumId, message.senderId, granteeId]));
    const active = grant && (grant.expiresAt == null || grant.expiresAt > now);
    states.set(message.id, active
      ? { kind: "album", albumId, expiresAt: grant.expiresAt?.toISOString() ?? null }
      : { kind: "album_expired", albumId });
  }
  return states;
}

/** De estas personas, cuáles marcó `meId` como favoritas (para la estrellita de Mensajes). */
async function favoritesAmong(meId: string, ids: string[]) {
  if (!ids.length) return new Set<string>();
  const rows = await db.select({ id: schema.favorite.favoriteId }).from(schema.favorite)
    .where(and(eq(schema.favorite.userId, meId), inArray(schema.favorite.favoriteId, ids)));
  return new Set(rows.map((r) => r.id));
}

/**
 * La bandeja, de a INBOX_LIMIT chats, del más reciente al más viejo. Con `before` y `beforeId` (la fecha y el id del
 * último chat de la página anterior) trae los que siguen. Los bloqueos y los chats sin mensajes se filtran en la
 * consulta, así una página corta quiere decir que no hay más.
 */
export async function inboxOf(userId: string, cursor?: { before: string; beforeId: string }) {
  // Los ms alcanzan: la fecha viaja en ISO y se compara redondeada igual que en la consulta.
  const at = sql`date_trunc('milliseconds', ${conversation.lastMessageAt})`;
  const before = cursor ? new Date(cursor.before).toISOString() : null;
  const otherId = sql<string>`case when ${conversation.userA} = ${userId} then ${conversation.userB} else ${conversation.userA} end`;
  const blocked = db.select({ blocked: sql`1` }).from(block).where(or(
    and(eq(block.blockerId, userId), eq(block.blockedId, otherId)),
    and(eq(block.blockedId, userId), eq(block.blockerId, otherId)),
  ));
  // El índice por conversación y fecha permite buscar solo el último mensaje visible de cada chat.
  const lastMessage = db.select().from(directMessage)
    .where(and(eq(directMessage.conversationId, conversation.id), visibleDm(userId)))
    .orderBy(desc(directMessage.createdAt), desc(directMessage.id)).limit(1).as("last_message");
  // Bloqueos y chats sin mensajes visibles (vacíos o vaciados) se filtran acá: una página corta quiere decir que no hay más.
  const rows = await db
    .select()
    .from(conversation).innerJoinLateral(lastMessage, sql`true`)
    .leftJoin(conversationSettings, settingsFor(userId, conversation.id))
    .where(and(
      or(eq(conversation.userA, userId), eq(conversation.userB, userId)),
      notExists(blocked),
      before && cursor
        ? sql`(${at} < ${before}::timestamptz or (${at} = ${before}::timestamptz and ${conversation.id} < ${cursor.beforeId}))`
        : undefined,
    ))
    .orderBy(desc(at), desc(conversation.id))
    .limit(INBOX_LIMIT);
  const visible = rows.map(({ conversation: cv, last_message: last, conversation_settings: settings }) => ({
    id: cv.id, lastMessageAt: cv.lastMessageAt, otherId: cv.userA === userId ? cv.userB : cv.userA, last, muted: settings?.muted ?? false,
  }));
  if (!visible.length) return [];
  const ids = visible.map((cv) => cv.id);
  const [authors, unreadCounts, favorites] = await Promise.all([
    authorsFor(visible.map((cv) => cv.otherId), { presence: true }),
    db.select({ id: directMessage.conversationId, unread: sql<number>`count(*)::int` }).from(directMessage)
      .where(and(inArray(directMessage.conversationId, ids), ne(directMessage.senderId, userId), isNull(directMessage.readAt), visibleDm(userId)))
      .groupBy(directMessage.conversationId),
    favoritesAmong(userId, visible.map((cv) => cv.otherId)),
  ]);
  const unreadById = new Map(unreadCounts.map((r) => [r.id, r.unread]));
  const states = await albumNoticeStates(userId, visible.map((cv) => ({ message: cv.last, otherId: cv.otherId })));
  return visible.map((cv) => ({
    id: cv.id, lastMessageAt: cv.lastMessageAt.toISOString(), muted: cv.muted,
    other: authors.get(cv.otherId), last: { ...serializeDm(cv.last), ...states.get(cv.last.id) }, unread: unreadById.get(cv.id) ?? 0,
    favorite: favorites.has(cv.otherId),
  }));
}

socialRoutes.get("/conversations", async (c) => {
  const cursor = z.object({ before: z.iso.datetime({ offset: true }), beforeId: z.string().min(1).max(64) })
    .safeParse({ before: c.req.query("before"), beforeId: c.req.query("beforeId") });
  if (!cursor.success && (c.req.query("before") || c.req.query("beforeId"))) {
    throw new HTTPException(400, { message: "Página inválida" });
  }
  return c.json(await inboxOf(c.get("user").id, cursor.data));
});

/**
 * Filtros de Mensajes: de las personas con las que tenés chat, cuáles cumplen los filtros de perfil.
 * Son los mismos de Gente; "en línea" y "no leídos" se miran en la app.
 */
socialRoutes.get("/conversations/matching", async (c) => {
  const me = c.get("user");
  await limit(me.id, "nearby");
  return c.json({ ids: await chatPeopleMatching(me.id, parseNearbyFilters(c.req.query())) });
});

/** Abre (o crea) la conversación con alguien. */
socialRoutes.post("/conversations", async (c) => {
  const me = c.get("user");
  const { userId } = z.object({ userId: z.string() }).parse(await c.req.json());
  if (userId === me.id) throw new HTTPException(400, { message: "No podés escribirte a vos" });
  if (await isBlocked(me.id, userId)) throw new HTTPException(404, { message: "Perfil no disponible" });
  const [p] = await db.select().from(profile).where(eq(profile.userId, userId));
  if (!p) throw new HTTPException(404, { message: "Perfil no disponible" });
  const key = pair(me.id, userId);
  // Solo cuenta para el límite si es una charla nueva (abrir una que ya existe no suma)
  const [existing] = await db.select({ id: conversation.id }).from(conversation)
    .where(and(eq(conversation.userA, key.userA), eq(conversation.userB, key.userB)));
  if (existing) return c.json({ id: existing.id });
  // Con una cuenta suspendida la charla que ya había se puede seguir leyendo, pero no se abre una nueva
  if (isSuspended(p)) throw new HTTPException(404, { message: "Perfil no disponible" });
  await limit(me.id, "newChat");
  await db.insert(conversation).values({ id: newId(), ...key }).onConflictDoNothing();
  const [conv] = await db
    .select()
    .from(conversation)
    .where(and(eq(conversation.userA, key.userA), eq(conversation.userB, key.userB)));
  return c.json({ id: conv.id });
});

socialRoutes.get("/conversations/:id", async (c) => {
  const me = c.get("user");
  const { conv, otherId } = await myConversation(c.req.param("id"), me.id);
  if (await isBlocked(me.id, otherId)) return c.notFound();
  const [authors, [settings], unavailable] = await Promise.all([
    authorsFor([otherId], { presence: true }),
    db.select({ muted: conversationSettings.muted }).from(conversationSettings).where(settingsFor(me.id, conv.id)),
    isUnavailable(otherId),
  ]);
  return c.json({ id: conv.id, other: authors.get(otherId), muted: settings?.muted ?? false, ...(unavailable && { unavailable }) });
});

socialRoutes.put("/conversations/:id/notifications", async (c) => {
  const { id: userId } = c.get("user");
  const { conv, otherId } = await myConversation(c.req.param("id"), userId);
  if (await isBlocked(userId, otherId)) return c.notFound();
  const input = z.object({ muted: z.boolean() }).safeParse(await c.req.json().catch(() => null));
  if (!input.success) throw new HTTPException(400, { message: "Elegí si querés recibir avisos de este chat" });
  const { muted } = input.data;
  await db.insert(conversationSettings).values({ conversationId: conv.id, userId, muted })
    .onConflictDoUpdate({ target: [conversationSettings.userId, conversationSettings.conversationId], set: { muted } });
  emitToUser(userId, DM_EVENTS.settings, { conversationId: conv.id, change: "muted", muted } satisfies DmSettingsChange);
  return c.json({ muted });
});

socialRoutes.delete("/conversations/:id", async (c) => {
  const { id: userId } = c.get("user");
  const { conv } = await myConversation(c.req.param("id"), userId);
  const clearedAt = new Date();
  await db.insert(conversationSettings).values({ conversationId: conv.id, userId, clearedAt })
    .onConflictDoUpdate({
      target: [conversationSettings.userId, conversationSettings.conversationId],
      set: { clearedAt: sql`greatest(${conversationSettings.clearedAt}, ${clearedAt.toISOString()})` },
    });
  emitToUser(userId, DM_EVENTS.settings, { conversationId: conv.id, change: "cleared" } satisfies DmSettingsChange);
  return c.json({ ok: true });
});

socialRoutes.get("/conversations/:id/summary", async (c) => {
  const me = c.get("user");
  const { conv, otherId } = await myConversation(c.req.param("id"), me.id);
  if (await isBlocked(me.id, otherId)) return c.notFound();

  const unread = alias(directMessage, "unread");
  const unreadCount = db.select({ count: sql<number>`count(*)::int` }).from(unread)
    .where(and(eq(unread.conversationId, conv.id), eq(unread.senderId, otherId), isNull(unread.readAt), visibleDm(me.id, unread)));
  const [last] = await db.select({
    message: directMessage,
    unread: sql<number>`(${unreadCount})`.as("unread_count"),
    muted: conversationSettings.muted,
  }).from(directMessage)
    .leftJoin(conversationSettings, settingsFor(me.id, conv.id))
    .where(and(eq(directMessage.conversationId, conv.id), visibleDm(me.id)))
    .orderBy(desc(directMessage.createdAt), desc(directMessage.id))
    .limit(1);
  if (!last) return c.json(null);
  const [states, authors, favorites] = await Promise.all([
    albumNoticeStates(me.id, [{ message: last.message, otherId }]),
    authorsFor([otherId], { presence: true }),
    favoritesAmong(me.id, [otherId]),
  ]);
  return c.json({
    id: conv.id, lastMessageAt: new Date(Math.max(conv.lastMessageAt.getTime(), last.message.createdAt.getTime())).toISOString(),
    other: authors.get(otherId), last: { ...serializeDm(last.message), ...states.get(last.message.id) }, unread: last.unread, muted: last.muted ?? false,
    favorite: favorites.has(otherId),
  });
});

socialRoutes.get("/conversations/:id/messages", async (c) => {
  const me = c.get("user");
  const { conv, otherId } = await myConversation(c.req.param("id"), me.id);
  if (await isBlocked(me.id, otherId)) return c.notFound();
  // Página anterior: `before` (fecha del mensaje más viejo que ya tenés) y, si la mandás, `beforeId` para desempatar.
  const before = c.req.query("before");
  const beforeId = c.req.query("beforeId");
  const conds = [eq(directMessage.conversationId, conv.id), visibleDm(me.id)];
  if (before) {
    const at = new Date(before);
    if (Number.isNaN(at.getTime())) throw new HTTPException(400, { message: "Página inválida" });
    conds.push(beforeId
      ? or(lt(directMessage.createdAt, at), and(eq(directMessage.createdAt, at), lt(directMessage.id, beforeId)))!
      : lt(directMessage.createdAt, at));
  }
  const rows = await db
    .select({ message: directMessage, senderCreatedAt: schema.user.createdAt })
    .from(directMessage)
    .innerJoin(schema.user, eq(directMessage.senderId, schema.user.id))
    .where(and(...conds))
    .orderBy(desc(directMessage.createdAt), desc(directMessage.id))
    .limit(50);
  const loaded = rows.map(({ message }) => message);
  const linksOk = new Map(rows.map(({ message, senderCreatedAt }) => [message.id, canOpenLinks(message.createdAt, senderCreatedAt)]));
  const [reactions, states] = await Promise.all([
    reactionsFor(loaded.map((m) => m.id)),
    albumNoticeStates(me.id, loaded.map((message) => ({ message, otherId }))),
  ]);
  const loadedById = new Map(loaded.map(m => [m.id, m]));
  const messages = (await serializeDms(loaded.reverse(), reactions))
    .map((m) => ({ ...m, ...states.get(m.id), ...senderKey(loadedById.get(m.id)!, me.id), canOpenLinks: linksOk.get(m.id) ?? false }));
  return c.json({ messages, hasMore: rows.length === 50 });
});

socialRoutes.post("/conversations/:id/messages", async (c) => {
  const me = c.get("user");
  const { conv, otherId } = await myConversation(c.req.param("id"), me.id);
  if (await isBlocked(me.id, otherId)) throw new HTTPException(404, { message: "Perfil no disponible" });

  const idempotencyKey = messageKey(c.req.header("Idempotency-Key"));
  async function previous(reader: Pick<typeof db, "select">) {
    if (!idempotencyKey) return;
    const [existing] = await reader.select().from(directMessage).where(and(eq(directMessage.senderId, me.id), eq(directMessage.idempotencyKey, idempotencyKey)));
    if (existing && existing.conversationId !== conv.id) throw new HTTPException(409);
    return existing;
  }

  const existing = await previous(db);
  if (existing) {
    const [message] = await serializeDms([existing]);
    return c.json({ ...message, ...senderKey(existing, me.id), canOpenLinks: canOpenLinks(existing.createdAt, me.createdAt) });
  }
  // Va después de buscar el mensaje repetido: si ya se había guardado, el reintento recibe esa confirmación
  if (await isUnavailable(otherId)) throw new HTTPException(404, { message: "Este perfil no está disponible." });
  const multipart = (c.req.header("content-type") ?? "").includes("multipart/form-data");
  let body: string | null = null;
  let photoKey: string | null = null;
  let photoAi: AiOrigin | null = null;
  let expiring = false;
  let replyToId: string | null = null;
  let storyId: string | null = null;
  if (multipart) {
    await limit(me.id, "dmPhoto");
    const form = await c.req.parseBody();
    expiring = form.expiring === "1";
    const file = form.file;
    if (!(file instanceof File)) throw new HTTPException(400, { message: "Falta la foto" });
    if (file.size > MAX_UPLOAD_BYTES) throw new HTTPException(413, { message: "La foto pesa demasiado (máx. 12 MB)" });
    replyToId = await replyToIdFor(typeof form.replyToId === "string" ? form.replyToId.trim() : undefined, conv.id);
    const bytes = await file.arrayBuffer();
    photoAi = await aiOriginOf(bytes, form.ai);
    try {
      photoKey = await saveImage(bytes);
    } catch (error) {
      if (error instanceof InvalidImageError) throw new HTTPException(400, { message: error.message });
      throw error;
    }
  } else {
    await limit(me.id, "dm");
    const r = z.object({
      body: z.string().trim().min(1).max(2000),
      replyToId: z.string().trim().min(1).max(64).optional(),
      storyId: z.string().trim().min(1).max(64).optional(),
    }).safeParse(await c.req.json());
    if (!r.success) throw new HTTPException(400, { message: "Mensaje vacío o demasiado largo" });
    body = r.data.body;
    replyToId = await replyToIdFor(r.data.replyToId, conv.id);
    storyId = await storyIdFor(r.data.storyId, me.id, otherId);
  }

  // El índice único decide qué pedido guarda el mensaje si llegan dos reintentos juntos.
  const { row, fresh } = await db.transaction(async (tx) => {
    const now = new Date();
    const [inserted] = await tx.insert(directMessage).values({
      id: newId(),
      idempotencyKey,
      conversationId: conv.id,
      senderId: me.id,
      kind: photoKey ? "photo" : "text",
      body, photoKey, photoAi, expiring, replyToId, storyId, createdAt: now,
    }).onConflictDoNothing({ target: [directMessage.senderId, directMessage.idempotencyKey] }).returning();
    if (!inserted) {
      const saved = await previous(tx);
      if (!saved) throw new HTTPException(409);
      return { row: saved, fresh: false };
    }
    await tx.update(conversation).set({
      lastMessageAt: sql`greatest(${conversation.lastMessageAt}, ${now.toISOString()}::timestamptz)`,
    }).where(eq(conversation.id, conv.id));
    return { row: inserted, fresh: true };
  }).catch(async (error) => {
    // Si se perdió la respuesta al commit, la foto puede estar en uso.
    if (photoKey) {
      const [linked] = await db.select({ id: directMessage.id }).from(directMessage).where(eq(directMessage.photoKey, photoKey));
      if (!linked) await deleteFileDurably(photoKey, "foto de mensaje no enviada");
    }
    throw error;
  });
  if (!fresh && photoKey) await deleteFileDurably(photoKey, "foto de mensaje duplicada");
  const [serialized] = await serializeDms([row]);
  const publicMessage = { ...serialized, canOpenLinks: canOpenLinks(row.createdAt, me.createdAt) };
  const msg = { ...publicMessage, ...senderKey(row, me.id) };
  if (!fresh) return c.json(msg);
  emitToUser(me.id, DM_EVENTS.message, msg);
  emitToUser(otherId, DM_EVENTS.message, publicMessage);
  // Notificación discreta (sin nombre ni contenido). Respeta si silenciaste ese chat (ver pushDm).
  pushDm(otherId, conv.id).catch(() => {});
  return c.json(msg);
});

/**
 * Abrir una foto temporal. Solo quien la recibe, una sola vez.
 * Después de unos segundos el archivo se borra del servidor.
 * (No se puede evitar una captura de pantalla: eso lo avisa la app.)
 */
socialRoutes.post("/conversations/:id/messages/:mid/open", async (c) => {
  const me = c.get("user");
  const { conv } = await myConversation(c.req.param("id"), me.id);
  const [row] = await db
    .update(directMessage)
    .set({ openedAt: new Date() })
    .where(and(
      eq(directMessage.id, c.req.param("mid")),
      eq(directMessage.conversationId, conv.id),
      eq(directMessage.expiring, true),
      ne(directMessage.senderId, me.id),
      isNull(directMessage.openedAt),
      visibleDm(me.id),
    ))
    .returning();
  if (!row?.photoKey) throw new HTTPException(410, { message: "Esta foto ya se vio" });
  const key = row.photoKey;
  setTimeout(async () => {
    await deleteImageUnlessEvidence(key);
    await db.update(directMessage).set({ photoKey: null }).where(eq(directMessage.id, row.id)).catch(() => {});
  }, EXPIRING_GRACE_MS);
  emitToUser(row.senderId, DM_EVENTS.opened, { conversationId: conv.id, id: row.id });
  return c.json({ photo: imageUrl(key), seconds: EXPIRING_SECONDS });
});

/** Desenviar: borra el mensaje para las dos personas. */
socialRoutes.delete("/conversations/:id/messages/:mid", async (c) => {
  const me = c.get("user");
  const { conv, otherId } = await myConversation(c.req.param("id"), me.id);
  const [existing] = await db
    .select()
    .from(directMessage)
    .where(and(eq(directMessage.id, c.req.param("mid")), eq(directMessage.conversationId, conv.id), eq(directMessage.senderId, me.id)));
  if (!existing) return c.notFound();
  // Los avisos de álbum muestran el estado de lo compartido: no se desenvían, se actualizan solos.
  if (existing.kind === "album" || existing.kind === "album_revoked" || existing.kind === "album_expired") {
    throw new HTTPException(400, { message: "Los avisos de álbum no se pueden desenviar" });
  }
  const [row] = await db
    .delete(directMessage)
    .where(eq(directMessage.id, existing.id))
    .returning();
  if (!row) return c.notFound();
  if (row.photoKey) await deleteImageUnlessEvidence(row.photoKey);
  await db.delete(schema.reaction).where(eq(schema.reaction.messageId, row.id));
  const payload = { conversationId: conv.id, id: row.id };
  emitToUser(me.id, DM_EVENTS.deleted, payload);
  emitToUser(otherId, DM_EVENTS.deleted, payload);
  return c.json({ ok: true });
});

socialRoutes.post("/conversations/:id/read", async (c) => {
  const me = c.get("user");
  const { conv, otherId } = await myConversation(c.req.param("id"), me.id);
  if (await isBlocked(me.id, otherId)) return c.notFound();
  const messageId = z.string().min(1).max(128);
  // Las pestañas abiertas antes del despliegue todavía mandan un POST sin cuerpo.
  const legacyRequest = (await c.req.text()).length === 0;
  const input = z.object({
    messageIds: z.array(messageId).max(READ_RECEIPT_LIMIT),
    beforeId: messageId.optional(),
  })
    .safeParse(legacyRequest ? { messageIds: [] } : await c.req.json().catch(() => null));
  if (!input.success) throw new HTTPException(400, { message: "Faltan los mensajes vistos" });
  const { messageIds, beforeId } = input.data;
  if (!legacyRequest && !messageIds.length && !beforeId) return c.json({ ok: true, changed: false });
  const oldest = alias(directMessage, "oldest_loaded");
  const boundary = beforeId
    ? db.select({ createdAt: oldest.createdAt, id: oldest.id }).from(oldest)
        .where(and(eq(oldest.id, beforeId), eq(oldest.conversationId, conv.id)))
    : undefined;
  const now = new Date();
  const unreadFromOther = and(eq(directMessage.conversationId, conv.id), eq(directMessage.senderId, otherId), isNull(directMessage.readAt), visibleDm(me.id));
  const receipt = await db.transaction(async (tx) => {
    const explicit = messageIds.length ? await tx.update(directMessage).set({ readAt: now })
      .where(and(unreadFromOther, inArray(directMessage.id, messageIds))).returning({ id: directMessage.id }) : [];
    let through: { createdAt: string; id: string } | undefined;
    if (legacyRequest || boundary) {
      const older = tx.$with("older").as(tx.update(directMessage).set({ readAt: now })
        .where(and(unreadFromOther, boundary && sql`(${directMessage.createdAt}, ${directMessage.id}) < (${boundary})`))
        .returning({ createdAt: directMessage.createdAt, id: directMessage.id }));
      const [last] = await tx.with(older).select().from(older).orderBy(desc(older.createdAt), desc(older.id)).limit(1);
      if (last) through = { createdAt: last.createdAt.toISOString(), id: last.id };
    }
    if (!explicit.length && !through) return null;
    return { audience: "sender", conversationId: conv.id, readAt: now.toISOString(), messageIds: explicit.map(({ id }) => id), through } satisfies DmReadReceipt;
  });
  const receiptId = receipt ? newId() : null;
  if (receipt && receiptId) {
    emitToUser(otherId, DM_EVENTS.read, receipt);
    emitToUser(me.id, DM_EVENTS.read, {
      audience: "reader", conversationId: conv.id, receiptId,
    } satisfies DmReadReceipt);
  }
  return c.json({ ok: true, changed: Boolean(receiptId), receiptId });
});

// ---------- Bloqueos ----------

socialRoutes.get("/blocks", async (c) => {
  const me = c.get("user");
  const rows = await db.select().from(block).where(eq(block.blockerId, me.id)).orderBy(desc(block.createdAt));
  const authors = await authorsFor(rows.map((r) => r.blockedId));
  return c.json(rows.map((r) => authors.get(r.blockedId) ?? { id: r.blockedId, name: "Cuenta borrada", age: 0, photo: null }));
});

/** Bloqueos de a una página, con búsqueda por nombre (pantalla Personas bloqueadas). */
socialRoutes.get("/blocks/page", async (c) => {
  const me = c.get("user");
  return c.json(await blockedPage(me.id, blocksQuerySchema.parse(c.req.query())));
});

socialRoutes.post("/blocks", async (c) => {
  const me = c.get("user");
  const { userId } = z.object({ userId: z.string() }).parse(await c.req.json());
  if (userId === me.id) throw new HTTPException(400, { message: "No podés bloquearte a vos" });
  const added = await db.transaction(async (tx) => {
    const [row] = await tx.insert(block).values({ blockerId: me.id, blockedId: userId })
      .onConflictDoNothing().returning({ id: block.blockedId });
    if (!row) return false;
    // Al bloquear se corta el acceso a los álbumes en las dos direcciones.
    await tx.delete(schema.albumGrant).where(or(
      and(eq(schema.albumGrant.ownerId, me.id), eq(schema.albumGrant.granteeId, userId)),
      and(eq(schema.albumGrant.ownerId, userId), eq(schema.albumGrant.granteeId, me.id)),
    ));
    return true;
  });
  if (added) {
    // Los avisos de álbum quedan como revocados: al desbloquear, el chat muestra el estado real.
    // Emitimos después del commit. Si el proceso se interrumpe, las consultas igual reflejan que el acceso terminó.
    await markAlbumNoticesRevoked(me.id, userId, null);
    await markAlbumNoticesRevoked(userId, me.id, null);
    for (const id of [me.id, userId]) emitToUser(id, DM_EVENTS.access, null);
  }
  return c.json({ ok: true });
});

socialRoutes.delete("/blocks/:userId", async (c) => {
  const me = c.get("user");
  const userId = c.req.param("userId");
  const [removed] = await db.delete(block).where(and(eq(block.blockerId, me.id), eq(block.blockedId, userId))).returning({ id: block.blockedId });
  if (!removed) return c.json({ ok: true });
  for (const id of [me.id, userId]) emitToUser(id, DM_EVENTS.access, null);
  return c.json({ ok: true });
});

// ---------- Reportes ----------

export { REPORT_REASONS } from "../moderation.js";

socialRoutes.post("/reports", async (c) => {
  const me = c.get("user");
  await limit(me.id, "report");
  await limit(me.id, "reportDay");
  const multipart = /^multipart\/form-data(?:;|$)/i.test(c.req.header("content-type") ?? "");
  const body = await (multipart ? c.req.parseBody() : c.req.json()).catch(() => null);
  const file: unknown = multipart ? body?.file : undefined;
  const r = z
    .object({
      userId: z.string().optional(),
      groupId: z.string().optional(),
      reason: z.enum(REPORT_REASONS),
      details: z.string().trim().max(REPORT_DETAILS_MAX),
      messageId: z.string().optional(),
      messageKind: z.enum(["group", "dm", "story"]).optional(),
    })
    .safeParse(body);
  const tooShort = (reason: string) => new HTTPException(400, { message: `Contanos qué pasó, con al menos ${reportDetailsMin(reason)} caracteres` });
  if (!r.success) {
    const badReason = r.error.issues.some((issue) => issue.path[0] === "reason");
    throw badReason ? new HTTPException(400, { message: "Elegí un motivo" }) : tooShort(String(body?.reason));
  }
  if (r.data.messageKind && !r.data.messageId) {
    throw new HTTPException(400, { message: "Falta el mensaje o la historia que querés reportar" });
  }
  if (r.data.details.length < reportDetailsMin(r.data.reason)) throw tooShort(r.data.reason);
  const { userId: maybeUser, groupId, ...rest } = r.data;

  if (file !== undefined) {
    if (!reportCapturesEnabled() || groupId || isMinorReason(rest.reason) || me.id === maybeUser) {
      throw new HTTPException(400, { message: "Este reporte no admite capturas adjuntas" });
    }
    if (!(file instanceof File) || !file.size) throw new HTTPException(400, { message: "Elegí una captura válida" });
    if (file.size > MAX_UPLOAD_BYTES) throw new HTTPException(413, { message: "La captura supera los 12 MB" });
  }

  // Reporte de un grupo: por su nombre, su descripción o lo que pasa adentro. Se guarda copia del nombre y la descripción.
  if (groupId) {
    const [g] = await db.select().from(schema.group).where(eq(schema.group.id, groupId));
    if (!g || g.removedAt) throw new HTTPException(404, { message: "Ese grupo no existe" });
    if (g.isGeneral) throw new HTTPException(400, { message: "El chat general no se reporta: reportá el mensaje o a la persona" });
    await db.insert(report).values({
      id: newId(), reporterId: me.id, targetUserId: null, groupId: g.id,
      reason: rest.reason, details: rest.details,
      targetName: g.name, messageBody: [g.name, g.description].filter(Boolean).join(" · "),
    });
    await afterReport(me.id, rest.reason);
    return c.json({ ok: true });
  }
  if (!maybeUser) throw new HTTPException(400, { message: "Falta a quién reportás" });
  const userId = maybeUser;
  // Copia para moderación (ver report en schema.ts y docs/MODERACION.md)
  let messageBody: string | null = null;
  let evidenceKeys: string[] = [];
  if (rest.messageId) {
    // El mensaje adjunto tiene que ser de la persona reportada y de una charla o grupo donde está quien reporta
    let ok = false;
    let unavailable = "Ese mensaje no corresponde a este reporte";
    if (rest.messageKind === "dm") {
      const [m] = await db.select().from(directMessage).where(eq(directMessage.id, rest.messageId));
      const [conv] = m ? await db.select().from(conversation).where(eq(conversation.id, m.conversationId)) : [];
      ok = Boolean(m && conv && m.senderId === userId && (conv.userA === me.id || conv.userB === me.id));
      if (ok) {
        messageBody = m.body;
        evidenceKeys = m.photoKey ? [m.photoKey] : [];
      }
    } else if (rest.messageKind === "group") {
      const [m] = await db.select().from(schema.groupMessage).where(eq(schema.groupMessage.id, rest.messageId));
      const [mem] = m
        ? await db.select().from(schema.groupMember)
            .where(and(eq(schema.groupMember.groupId, m.groupId), eq(schema.groupMember.userId, me.id)))
        : [];
      ok = Boolean(m && mem && m.userId === userId && canSeeMessage(mem, m));
      if (ok && (m.photoKey || m.audioKey)) {
        const kind = m.audioKey ? "audio" : "photo";
        const label = kind === "audio" ? "Esta nota de voz" : "Esta foto";
        if (me.id === userId || m.status !== "published" || (await isBlocked(me.id, userId))) {
          throw new HTTPException(400, { message: `${label} no está disponible para reportar` });
        }
        const outcome = await reportGroupAttachment(kind, {
          messageId: m.id, groupId: m.groupId, reporterId: me.id, targetUserId: userId, reason: rest.reason, details: rest.details,
        });
        if (!outcome) throw new HTTPException(400, { message: `${label} ya no está disponible` });
        if (outcome.hidden) {
          emitToGroupRoom(m.groupId, `group:${kind}-visibility`, { id: m.id, groupId: m.groupId, hidden: true });
          const notice = { title: kind === "audio" ? "Nota de voz para revisar" : "Foto grupal para revisar", body: "Abrí Moderación para revisar el reporte.", url: "/admin", tag: `grupo-${kind}-${m.id}` };
          // La tarjeta permite que el equipo con Suspensiones decida sobre la cuenta.
          void notifyStaff("sanctions", notice).catch(console.error);
          void notifyStaff("reports", notice).catch(console.error);
        }
        // Pasa por la alerta de spam de reportes igual que el resto (ver afterReport)
        if (outcome.fresh) await afterReport(me.id, rest.reason);
        return c.json({ ok: true });
      }
      // Si es una encuesta, la copia lleva la pregunta y las opciones
      if (ok) messageBody = await pollReportText(m.id, m.body);
    } else if (rest.messageKind === "story") {
      const [s] = await db.select().from(schema.story).where(eq(schema.story.id, rest.messageId));
      // Solo historias ajenas, vigentes y visibles para quien reporta. El archivo queda como prueba.
      ok = Boolean(s && s.authorId === userId && me.id !== userId && await canViewStory(me.id, s));
      if (ok && s) evidenceKeys = [s.key];
      else unavailable = "Esa historia no está disponible para reportar";
    }
    if (!ok) throw new HTTPException(400, { message: unavailable });
  } else if (isUrgent(rest.reason)) {
    // Perfil reportado por algo urgente (por ejemplo, una foto de una persona menor): sus fotos públicas quedan como prueba
    const pics = await db.select({ key: photo.key }).from(photo).where(and(eq(photo.userId, userId), eq(photo.isPrivate, false)));
    evidenceKeys = pics.map((p) => p.key);
  }
  if (!rest.messageId) {
    // Su "para ya" dura media hora: si está activo, lo que se ve queda como prueba del reporte
    const ready = (await activeParaYa([userId])).get(userId);
    if (ready && !(await isBlocked(me.id, userId))) {
      messageBody = ready.text;
      evidenceKeys = [...evidenceKeys, ...(await paraYaKeys(userId))];
    }
  }
  const [target] = await db.select({ name: profile.displayName }).from(profile).where(eq(profile.userId, userId));
  let captureKey: string | null = null;
  if (file instanceof File) {
    try {
      captureKey = await saveReportCapture(await file.arrayBuffer());
    } catch {
      throw new HTTPException(400, { message: "No pudimos leer la captura. Probá con JPG, PNG o WebP." });
    }
  }
  try {
    await db.insert(report).values({
      id: newId(), reporterId: me.id, targetUserId: userId, ...rest,
      targetName: target?.name ?? null, messageBody, evidenceKeys, captureKey,
    });
  } catch (error) {
    if (captureKey) await deleteFileDurably(captureKey, "captura de reporte no guardada");
    throw error;
  }
  await afterReport(me.id, rest.reason);
  // Si con este reporte ya son varias personas por lo mismo, moderación tiene un día para revisarlo (ver autoSuspend.ts)
  warnIfReachingAutoSuspend(userId, rest.reason, me.id).catch((e) => console.error("warnIfReachingAutoSuspend", e));
  return c.json({ ok: true });
});

/**
 * Después de guardar un reporte: lo urgente (menores, contenido íntimo sin consentimiento, amenazas) le avisa a
 * moderación al instante, salvo que quien reporta esté en alerta de spam de reportes o sus reportes no cuenten (ver
 * reportSpam.ts). En ese caso el reporte queda igual en la cola, y moderación recibe un solo aviso de la alerta cuando
 * salta. Si moderación ignora la alerta, sus reportes urgentes vuelven a avisar.
 * Los reportes por menor de edad avisan siempre, vengan de quien vengan.
 */
async function afterReport(reporterId: string, reason: string) {
  const minor = isMinorReason(reason);
  // Si la cuenta reportada está por volver de una suspensión con plazo, espera a que alguien revise el reporte
  if (minor) await holdMinorSuspensions().catch((e) => console.error("holdMinorSuspensions", e));
  // Una cuenta cuyos reportes no cuentan (decisión de moderación) no manda avisos. Su reporte queda en la cola igual.
  if (!minor && await isMutedReporter(reporterId).catch(() => false)) return;
  // Si alguien ignoró la alerta (eran reportes de verdad), lo urgente vuelve a avisar al instante
  const { targets, flagged } = await reportSpamStatus(reporterId).catch(() => ({ targets: 0, flagged: false }));
  if (flagged) {
    if (targets === REPORT_SPAM_TARGETS) {
      notifyStaff("sanctions", {
        title: "Posible spam de reportes",
        body: "Una cuenta reportó a muchas personas en poco tiempo. Revisalo en Moderación.",
        url: "/admin",
        tag: "spam-reportes",
      }).catch((e) => console.error("notifyStaff", e));
    }
    if (!minor) return;
  }
  if (isUrgent(reason)) notifyModeratorsUrgent(reason).catch((e) => console.error("notifyModeratorsUrgent", e));
}
