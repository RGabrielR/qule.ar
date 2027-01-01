import { GROUP_TAG_COUNT, groupTagsFromQuery, isGroupTag } from "@mortero/shared/groupTags";
import { promptQuote } from "@mortero/shared/nightPrompts";
import { activeSuspension, isSuspended } from "../suspensionStatus.js";
import { GROUP_AUDIO_MAX_BYTES, GROUP_AUDIO_MAX_SECONDS } from "@mortero/shared/groupAudio";
import { and, asc, desc, eq, exists, gt, ilike, inArray, isNotNull, isNull, lt, ne, notInArray, or, sql, type SQL } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { aiOriginOf, aiOut } from "../aiOrigin.js";
import { stripBidiControls } from "../names.js";
import { nextSlot } from "../antispam.js";
import { db, schema } from "../db/index.js";
import { profileNameMatches } from "../profileNameSearch.js";
import { DEFAULT_SPAM_RULES } from "../db/schema.js";
import { env } from "../env.js";
import { ageFrom, authorsFor, blockedWith, messageKey, newId, requireProfile, requireUser, thumbUrl, type AppEnv } from "../lib.js";
import { inviteCandidates, parseInviteFilters } from "../inviteCandidates.js";
import { autoHiddenGroups, autoHiddenUsers, deleteImageUnlessEvidence, forbiddenGroupText, groupIsEvidence, OFF_PLATFORM_MESSAGE, offPlatformSignal, reportMinorGroupAttempt } from "../moderation.js";
import { BULK_MAX, bulkInput, pendingConds, requestFilters, requestPage } from "../joinRequests.js";
import { limit } from "../ratelimit.js";
import { AudioBusyError, groupAudioFile, MAX_UPLOAD_BYTES, readImage, saveGroupAudio, saveImage } from "../storage.js";
import { deleteFileDurably } from "../deletions.js";
import { serveRangedMedia } from "../rangedMedia.js";
import { groupAudioVideo } from "../groupAudioShare.js";
import { emitPublishedMessage, emitToGroup, emitToGroupRoom, emitToUser, serializeGroupMessages, syncGroupRoom } from "../realtime.js";
import { broadcast, onBroadcast } from "../shared.js";
import { pushTo } from "../push.js";
import { groupMentionsInput, searchGroupMentions, unreadGroupMentions, validateGroupMentions } from "../groupMentions.js";
import { notifyGroupMessage } from "../groupNotify.js";
import { markGroupPublished, markGroupRead } from "../groupActivity.js";
import { visibleTo } from "../groupHistory.js";
import { canOpenGroupAttachment, groupAudioPilot, groupPhotoPilot } from "../groupAttachments.js";
import { heldLabel, markedPhoto } from "../markedPhotos.js";
import { viewerLabel } from "../viewerLabel.js";
import { forgetFile } from "../fileCache.js";
import { canBeOpenToAll, canEnterDirectly, closingOf, directEntryGroups, hasOpenEntry, isDoorOpen, isResting, nextOpenDay, nochebuenaGroupId, restingMessage } from "../openEntry.js";
import { dropPolls, POLL_QUESTION_MAX, pollOptionsInput, pollTotals } from "../polls.js";

const { group, groupMember, groupMessage, groupJoinRequest, groupInvite, groupPoll, groupPollVote, profile, user } = schema;

/** Días que tiene que esperar alguien rechazado o expulsado para volver a pedir ingreso. */
const REAPPLY_DAYS = 7;
/** Grupos que puede tener una misma persona como dueña (frena la creación masiva de grupos spam). */
const MAX_OWNED = 10;

type Role = "owner" | "moderator" | "member";
const canModerate = (role: string | null | undefined) => role === "owner" || role === "moderator";

export const groupRoutes = new Hono<AppEnv>();
groupRoutes.use("/groups/*", requireUser, requireProfile);
groupRoutes.use("/groups", requireUser, requireProfile);
// Mientras "Nadie brinda solo" descansa (ver nochebuenaRest.ts) no se lee, no se escribe y no se entra, tampoco siendo
// parte o administrándolo. Queda lo que depende solo de cada persona: irse, silenciarlo o cancelar su pedido.
const WHILE_RESTING = new Set(["leave", "notifications", "requests/mine"]);
groupRoutes.use("/groups/:id/*", async (c, next) => {
  const action = c.req.path.split("/groups/")[1]?.split("/").slice(1).join("/");
  if (action && !WHILE_RESTING.has(action) && isResting(c.req.param("id"))) throw new HTTPException(403, { message: restingMessage() });
  await next();
});

// ---------- Helpers ----------

/** ¿Contesta una consigna? Solo se puede en "Nadie brinda solo", que es donde salen. */
const isNightPromptQuote = (groupId: string, replyToId: string) => groupId === nochebuenaGroupId() && promptQuote(replyToId) !== null;

async function membership(groupId: string, userId: string) {
  const [g] = await db.select().from(group).where(eq(group.id, groupId));
  // Dado de baja: no existe para nadie de la app (queda guardado solo como prueba para moderación)
  if (!g || g.removedAt) throw new HTTPException(404, { message: "Ese grupo no existe" });
  const [m] = await db
    .select()
    .from(groupMember)
    .where(and(eq(groupMember.groupId, groupId), eq(groupMember.userId, userId)));
  return { group: g, member: m ?? null };
}

async function requireMod(groupId: string, userId: string) {
  const r = await membership(groupId, userId);
  if (!canModerate(r.member?.role)) throw new HTTPException(403, { message: "Solo dueño o moderadores" });
  return r as typeof r & { member: NonNullable<typeof r.member> };
}

/**
 * Cuántos miembros tiene cada grupo. Se guarda un minuto en memoria: el grupo general tiene miles de miembros
 * y contarlos en cada pedido de la lista de grupos era de lo más pesado para la base. Al entrar o salir alguien
 * se olvida el número de ese grupo en todos los procesos del API (forgetMemberCount), así que quien entra ve el
 * número nuevo enseguida.
 */
const COUNT_TTL_MS = 60_000;
const countCache = new Map<string, { n: number; at: number }>();
const forgetMemberCount = (groupId: string) => broadcast("forgetMemberCount", groupId);
onBroadcast("forgetMemberCount", (id) => countCache.delete(String(id)));

async function memberCounts(ids: string[]) {
  const map = new Map<string, number>();
  const now = Date.now();
  const missing: string[] = [];
  for (const id of new Set(ids)) {
    const hit = countCache.get(id);
    if (hit && now - hit.at < COUNT_TTL_MS) map.set(id, hit.n);
    else missing.push(id);
  }
  if (!missing.length) return map;
  const rows = await db
    .select({ groupId: groupMember.groupId, n: sql<number>`count(*)::int` })
    .from(groupMember)
    .where(inArray(groupMember.groupId, missing))
    .groupBy(groupMember.groupId);
  const counted = new Map(rows.map((r) => [r.groupId, r.n]));
  for (const id of missing) {
    const n = counted.get(id) ?? 0;
    map.set(id, n);
    countCache.set(id, { n, at: now });
  }
  // Que no crezca sin límite con grupos borrados
  if (countCache.size > 5000) for (const [id, v] of countCache) if (now - v.at >= COUNT_TTL_MS) countCache.delete(id);
  return map;
}

async function pendingCounts(ids: string[]) {
  const map = new Map<string, number>();
  if (!ids.length) return map;
  const rows = await db
    .select({ groupId: groupJoinRequest.groupId, n: sql<number>`count(*)::int` })
    .from(groupJoinRequest)
    .where(and(inArray(groupJoinRequest.groupId, ids), eq(groupJoinRequest.status, "pending")))
    .groupBy(groupJoinRequest.groupId);
  for (const r of rows) map.set(r.groupId, r.n);
  return map;
}

/** Estado de una persona respecto de varios grupos: solicitud pendiente o período de espera. */
async function requestStateFor(userId: string, ids: string[]) {
  const map = new Map<string, { pending: boolean; pendingMessage: string | null; cooldownUntil: string | null }>();
  if (!ids.length) return map;
  const since = new Date(Date.now() - REAPPLY_DAYS * 86_400_000);
  const rows = await db
    .select()
    .from(groupJoinRequest)
    .where(and(
      eq(groupJoinRequest.userId, userId),
      inArray(groupJoinRequest.groupId, ids),
      or(
        eq(groupJoinRequest.status, "pending"),
        and(inArray(groupJoinRequest.status, ["rejected", "removed"]), gt(groupJoinRequest.resolvedAt, since)),
      ),
    ));
  for (const r of rows) {
    const cur = map.get(r.groupId) ?? { pending: false, pendingMessage: null, cooldownUntil: null };
    if (r.status === "pending") {
      cur.pending = true;
      cur.pendingMessage = r.message;
    }
    else if (r.resolvedAt) {
      const until = new Date(r.resolvedAt.getTime() + REAPPLY_DAYS * 86_400_000).toISOString();
      if (!cur.cooldownUntil || until > cur.cooldownUntil) cur.cooldownUntil = until;
    }
    map.set(r.groupId, cur);
  }
  return map;
}

/** Cuándo se abrió, para el aviso en el chat. Si nació abierto o ahora está cerrado, null: no hay nada que avisar. */
const openedAtOut = (g: Pick<typeof group.$inferSelect, "openToAll" | "openedAt">) =>
  g.openToAll ? g.openedAt?.toISOString() ?? null : null;

/** Avisa a dueño y moderadores (por ejemplo, que hay una solicitud nueva). */
async function notifyMods(groupId: string, event: string, payload: unknown) {
  const mods = await db
    .select({ userId: groupMember.userId })
    .from(groupMember)
    .where(and(eq(groupMember.groupId, groupId), inArray(groupMember.role, ["owner", "moderator"])));
  for (const m of mods) emitToUser(m.userId, event, payload);
  return mods.map((m) => m.userId);
}

const groupInput = z.object({
  name: z.string().transform(stripBidiControls).pipe(
    z.string().trim().min(3, "El nombre tiene que tener al menos 3 letras").max(40, "Máximo 40 caracteres"),
  ),
  description: z.string().trim().max(300, "Máximo 300 caracteres").nullish(),
  tags: z.array(z.string().refine(isGroupTag, "Elegí una etiqueta de la lista"))
    .max(GROUP_TAG_COUNT).transform((tags) => [...new Set(tags)]).optional(),
  // Grupo abierto: se entra sin que nadie acepte (ver openEntry.ts)
  openToAll: z.boolean().optional(),
});

/**
 * Cómo se comparan los nombres de grupo: sin mayúsculas, sin tildes y con los espacios juntos. "Mates  en el Parque"
 * y "mates en el parque" son el mismo nombre. La ñ se mantiene ("Año" y "Ano" no son lo mismo).
 */
const ACCENTS: Record<string, string> = { "á": "a", "é": "e", "í": "i", "ó": "o", "ú": "u", "ü": "u" };
export const groupNameKey = (name: string) =>
  name.trim().toLowerCase().replace(/[áéíóúü]/g, (ch) => ACCENTS[ch]).replace(/\s+/g, " ");
/** Lo mismo, en la base (translate y regexp_replace hacen lo que groupNameKey). */
const sqlNameKey = sql`regexp_replace(translate(lower(btrim(${group.name})), 'áéíóúü', 'aeiouu'), '\\s+', ' ', 'g')`;

/**
 * ¿Ya hay un grupo con ese nombre? Cuentan también los que moderación dio de baja (así nadie lo vuelve a armar igual
 * mientras se revisa) y el general.
 */
async function groupNameTaken(name: string, exceptId?: string) {
  const [taken] = await db.select({ id: group.id }).from(group)
    .where(and(sql`${sqlNameKey} = ${groupNameKey(name)}`, exceptId ? ne(group.id, exceptId) : undefined)).limit(1);
  return Boolean(taken);
}
const NAME_TAKEN = "Ya hay un grupo con ese nombre. Probá con otro.";

/** Un número entero entre min y max, con un error que dice qué campo está mal. */
const ruleNumber = (label: string, min: number, max: number) =>
  z.number({ error: `${label}: tiene que ser un número` }).int(`${label}: tiene que ser un número entero`)
    .min(min, `${label}: entre ${min} y ${max}`).max(max, `${label}: entre ${min} y ${max}`);

const rulesInput = z.object({
  intervalSeconds: ruleNumber("Segundos por mensaje", 5, 3600),
  burst: ruleNumber("Ráfaga", 1, 10),
  rotationWindow: ruleNumber("Rotación: mirar los últimos", 5, 100),
  rotationMax: ruleNumber("Rotación: máximo tuyos", 1, 50),
  newAccountHours: ruleNumber("Horas de cuenta nueva", 0, 24 * 30),
  maxQueued: ruleNumber("Máximo en cola", 1, 10),
});

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const r = schema.safeParse(input);
  if (!r.success) throw new HTTPException(400, { message: r.error.issues[0].message });
  return r.data;
}

// ---------- Nombres que no se permiten ----------

/**
 * Corta con 400 si el nombre o la descripción apunta a menores, venta, masajes o servicios sexuales.
 * Si es por menores, además le avisa a moderación quién lo intentó.
 */
async function rejectForbidden(u: { id: string; name: string }, name: string, description: string | null | undefined) {
  const bad = forbiddenGroupText(name, description);
  if (!bad) return;
  if (bad.kind === "menores") {
    await reportMinorGroupAttempt(u, bad.hit, [name, description].filter(Boolean).join("\n"))
      .catch((e) => console.error("reportMinorGroupAttempt", e));
  }
  throw new HTTPException(400, { message: bad.message });
}

// ---------- Cerrar y dar de baja ----------

/** Saca a todo el mundo de la sala en vivo del grupo y les avisa que ya no está. */
async function kickAll(groupId: string) {
  const members = await db.select({ userId: groupMember.userId }).from(groupMember).where(eq(groupMember.groupId, groupId));
  for (const m of members) {
    syncGroupRoom(m.userId, groupId, false);
    emitToUser(m.userId, "group:gone", { groupId });
  }
}

/** Da de baja un grupo: desaparece para todo el mundo y queda guardado 90 días como prueba (ver moderation.ts). */
export async function removeGroup(groupId: string, reason: string) {
  await kickAll(groupId);
  const [g] = await db.update(group).set({ removedAt: new Date(), removedReason: reason }).where(eq(group.id, groupId))
    .returning({ photoKey: group.photoKey });
  // Su foto pasa a verla solo moderación
  forgetFile(g?.photoKey);
}

/** El dueño cierra el grupo: si es prueba de un reporte, se da de baja (no se pierde); si no, se borra. También lo usa la limpieza automática (groupCleanup.ts). */
export async function closeGroup(groupId: string, reason: string) {
  if (await groupIsEvidence(groupId)) return removeGroup(groupId, reason);
  await kickAll(groupId);
  const files = await db.transaction(async (tx) => {
    await tx.select({ id: group.id }).from(group).where(eq(group.id, groupId)).for("update");
    const files = await tx.select({ photo: groupMessage.photoKey, audio: groupMessage.audioKey }).from(groupMessage).where(eq(groupMessage.groupId, groupId));
    await tx.delete(group).where(eq(group.id, groupId));
    return files;
  });
  for (const { photo, audio } of files) {
    if (photo) await deleteImageUnlessEvidence(photo);
    if (audio) await deleteImageUnlessEvidence(audio);
  }
}

// ---------- Listados ----------

/** La foto del grupo está marcada como explícita: va solo si es así, y cada cliente la tapa según su configuración. */
const explicitOut = (explicit: boolean | null) => explicit ? { photoExplicit: true as const } : {};

/** "Nadie brinda solo" no aparece en ninguna lista mientras descansa (ver nochebuenaRest.ts). */
function notResting() {
  const id = nochebuenaGroupId();
  return id && isResting(id) ? ne(group.id, id) : undefined;
}

/**
 * Mis grupos, como los chats: el general fijo arriba y después el del mensaje más nuevo. Con solicitudes
 * pendientes si modero y si hay mensajes sin leer. Todo sale de la fila del grupo y la de la membresía
 * (group.last_message_at y group_member.last_read_at), sin recorrer group_message.
 */
export async function groupsOf(userId: string) {
  const rows = await db
    .select({
      id: group.id, name: group.name, description: group.description, tags: group.tags, isGeneral: group.isGeneral, photoKey: group.photoKey, photoExplicit: group.photoExplicit,
      openToAll: group.openToAll, openedAt: group.openedAt, role: groupMember.role, muted: groupMember.muted, lastMessageAt: group.lastMessageAt, lastReadAt: groupMember.lastReadAt,
    })
    .from(groupMember)
    .innerJoin(group, eq(group.id, groupMember.groupId))
    .where(and(eq(groupMember.userId, userId), isNull(group.removedAt), notResting()))
    .orderBy(desc(group.isGeneral), sql`${group.lastMessageAt} desc nulls last`, asc(group.name));
  const ids = rows.map((r) => r.id);
  const counts = await memberCounts(ids);
  const pending = await pendingCounts(rows.filter((r) => canModerate(r.role)).map((r) => r.id));
  const mentions = await unreadGroupMentions(userId);
  return rows.map(({ photoKey, photoExplicit, lastMessageAt, lastReadAt, openedAt, ...r }) => ({
    ...r,
    openedAt: openedAtOut({ openToAll: r.openToAll, openedAt }),
    photo: thumbUrl(photoKey),
    ...explicitOut(photoExplicit),
    memberCount: counts.get(r.id) ?? 0,
    pendingCount: pending.get(r.id) ?? 0,
    lastMessageAt: lastMessageAt?.toISOString() ?? null,
    unread: !r.isGeneral && lastMessageAt != null && lastMessageAt > lastReadAt,
    mentions: mentions.get(r.id) ?? [],
  }));
}

groupRoutes.get("/groups", async (c) => c.json(await groupsOf(c.get("user").id)));

/** Grupos por página en Explorar. */
export const EXPLORE_PAGE = 60;
/** Un grupo tiene movimiento si alguien escribió en los últimos días. */
const ACTIVE_DAYS = 3;

/**
 * Todos los grupos, para explorar y pedir ingreso: los que tienen más gente primero, de a páginas.
 * Antes se traían los 200 más nuevos y recién ahí se ordenaban por miembros: cuando hubo más de 200 grupos,
 * los más viejos (que son los más grandes) dejaron de aparecer.
 * `offset` pide la página siguiente; `limit` (hasta 300) sirve para recargar de una vez lo que ya se ve.
 * `activos=1` deja solo los que tienen movimiento.
 */
groupRoutes.get("/groups/all", async (c) => {
  const u = c.get("user");
  const q = (c.req.query("q") ?? "").trim().slice(0, 40);
  const tags = groupTagsFromQuery(c.req.query("tags"));
  const offset = Math.max(0, Math.min(10_000, Number(c.req.query("offset")) || 0));
  const pageSize = Math.max(1, Math.min(300, Number(c.req.query("limit")) || EXPLORE_PAGE));
  const conds = [eq(group.isGeneral, false), isNull(group.removedAt)];
  if (q) conds.push(or(ilike(group.name, `%${q}%`), ilike(group.description, `%${q}%`))!);
  // Los que se sugieren al terminar el registro: con mensajes en los últimos días, así el pedido no queda en un grupo quieto
  if (c.req.query("activos") === "1") conds.push(gt(group.lastMessageAt, new Date(Date.now() - ACTIVE_DAYS * 86_400_000)));
  if (tags.length) conds.push(sql`${group.tags} @> ${JSON.stringify(tags)}::jsonb`);
  const awake = notResting();
  if (awake) conds.push(awake);
  // Cuenta con el índice de la clave de group_member (group_id, user_id)
  const members = sql<number>`(select count(*)::int from ${groupMember} where ${groupMember.groupId} = ${group.id})`;
  const page = await db.select({ g: group, n: members }).from(group).where(and(...conds))
    .orderBy(desc(members), desc(group.createdAt), asc(group.id))
    .limit(pageSize + 1)
    .offset(offset);
  const more = page.length > pageSize;
  const hiddenGroups = await autoHiddenGroups();
  const visible = page.slice(0, pageSize).filter((r) => !hiddenGroups.has(r.g.id)); // ocultos por precaución: varios reportes urgentes sin revisar
  const rows = visible.map((r) => r.g);
  const counts = new Map(visible.map((r) => [r.g.id, r.n]));
  const ids = rows.map((r) => r.id);
  const mine = ids.length
    ? await db.select().from(groupMember).where(and(eq(groupMember.userId, u.id), inArray(groupMember.groupId, ids)))
    : [];
  const roles = new Map(mine.map((m) => [m.groupId, m.role]));
  const states = await requestStateFor(u.id, ids);
  const openEntry = await directEntryGroups(rows.filter((g) => !roles.has(g.id)), u.id);
  const list = rows.map((g) => ({
    id: g.id,
    name: g.name,
    description: g.description,
    tags: g.tags,
    photo: thumbUrl(g.photoKey),
    photoAi: aiOut(g.photoAi),
    ...explicitOut(g.photoExplicit),
    memberCount: counts.get(g.id) ?? 0,
    role: roles.get(g.id) ?? null,
    pending: states.get(g.id)?.pending ?? false,
    cooldownUntil: states.get(g.id)?.cooldownUntil ?? null,
    openEntry: openEntry.has(g.id),
  }));
  return c.json({ groups: list, nextOffset: more ? offset + pageSize : null });
});

// ---------- Crear, editar, borrar ----------

groupRoutes.post("/groups", async (c) => {
  const u = c.get("user");
  const data = parse(groupInput, await c.req.json());
  await rejectForbidden(u, data.name, data.description);
  const [{ owned }] = await db
    .select({ owned: sql<number>`count(*)::int` })
    .from(groupMember)
    .where(and(eq(groupMember.userId, u.id), eq(groupMember.role, "owner")));
  if (owned >= MAX_OWNED) throw new HTTPException(400, { message: `Podés ser dueño de hasta ${MAX_OWNED} grupos` });
  if (await groupNameTaken(data.name)) throw new HTTPException(409, { message: NAME_TAKEN });
  const id = newId();
  await db.insert(group).values({ id, name: data.name, description: data.description ?? null, tags: data.tags ?? [], ownerId: u.id, openToAll: data.openToAll ?? false });
  await db.insert(groupMember).values({ groupId: id, userId: u.id, role: "owner" });
  forgetMemberCount(id);
  syncGroupRoom(u.id, id, true);
  return c.json({ id });
});

groupRoutes.get("/groups/:id", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  // Las consultas no dependen entre sí: van juntas para que el grupo abra antes
  const [counts, states, pendings, openEntry] = await Promise.all([
    memberCounts([g.id]),
    requestStateFor(u.id, [g.id]),
    canModerate(member?.role) ? pendingCounts([g.id]) : Promise.resolve(new Map<string, number>()),
    member ? false : directEntryGroups([g], u.id).then((open) => open.has(g.id)),
  ]);
  const state = states.get(g.id);
  const pending = pendings.get(g.id) ?? 0;
  return c.json({
    id: g.id,
    name: g.name,
    description: g.description,
    tags: g.tags,
    photo: thumbUrl(g.photoKey),
    photoAi: aiOut(g.photoAi),
    ...explicitOut(g.photoExplicit),
    isGeneral: g.isGeneral,
    rules: g.spamRules,
    role: member?.role ?? null,
    memberCount: counts.get(g.id) ?? 0,
    pending: state?.pending ?? false,
    pendingMessage: state?.pendingMessage ?? null,
    cooldownUntil: state?.cooldownUntil ?? null,
    openEntry,
    // Null si no se puede elegir. A quien no puede entrar directo no se le cuenta que para el resto es abierto
    openToAll: (member || openEntry) && canBeOpenToAll(g) ? g.openToAll : null,
    openedAt: member ? openedAtOut(g) : null,
    directEntry: canModerate(member?.role) && hasOpenEntry(g.id) ? (g.directEntryPaused ? "paused" : "open") : null,
    // "Nadie brinda solo" entre noche y noche: se agradece y se dice cuándo vuelve, también a quien es parte
    resting: isResting(g.id) ? { back: nextOpenDay() } : null,
    closing: member ? closingOf(g.id) : null,
    pendingCount: pending,
    photoPilot: Boolean(member && groupPhotoPilot(g)),
    // Las fotos se habilitan solas al cumplir el criterio (ver groupPhotoRollout.ts)
    photoAuto: env.GROUP_PHOTO_AUTO,
    photoUploadsPaused: g.photoUploadsPaused,
    audioPilot: Boolean(member && groupAudioPilot(g)),
    audioUploadsPaused: g.audioUploadsPaused,
    muted: member?.muted ?? false,
  });
});

// Silenciar o activar los avisos de un grupo (solo para vos)
groupRoutes.put("/groups/:id/notifications", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (!member) throw new HTTPException(403, { message: "No sos parte de este grupo" });
  const { muted } = parse(z.object({ muted: z.boolean() }), await c.req.json());
  await db.update(groupMember).set({ muted }).where(and(eq(groupMember.groupId, g.id), eq(groupMember.userId, u.id)));
  return c.json({ muted });
});

/** Editar nombre, descripción, si es abierto y reglas antispam (solo el dueño; el ritmo del general se cambia en /admin/general/pace). */
groupRoutes.patch("/groups/:id", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (member?.role !== "owner") throw new HTTPException(403, { message: "Solo el dueño puede editar el grupo" });
  const body = await c.req.json();
  const data = parse(groupInput.partial().extend({ rules: rulesInput.optional() }), body);
  await rejectForbidden(u, data.name ?? g.name, data.description !== undefined ? data.description : g.description);
  if (data.name !== undefined && groupNameKey(data.name) !== groupNameKey(g.name) && await groupNameTaken(data.name, g.id)) {
    throw new HTTPException(409, { message: NAME_TAKEN });
  }
  if (data.openToAll !== undefined && !canBeOpenToAll(g)) {
    throw new HTTPException(400, { message: "En este grupo no se puede cambiar cómo se entra" });
  }
  const entry = await db.transaction(async (tx) => {
    // Con el grupo bloqueado, como al entrar o al publicar: la hora de apertura queda después de todo lo que se habló
    const current = await lockActiveGroup(tx, g.id);
    const opens = data.openToAll === true && !current.openToAll;
    const openedAt = opens ? new Date() : current.openedAt;
    await tx
      .update(group)
      .set({
        ...(data.name !== undefined && { name: data.name }),
        ...(data.description !== undefined && { description: data.description ?? null }),
        ...(data.tags !== undefined && { tags: data.tags }),
        ...(data.openToAll !== undefined && { openToAll: data.openToAll, openedAt }),
        ...(data.rules && { spamRules: { ...DEFAULT_SPAM_RULES, ...data.rules } }),
      })
      .where(eq(group.id, g.id));
    // El aviso cuenta como algo sin leer: quienes escribieron cuando era cerrado se tienen que enterar
    if (opens) await markGroupPublished({ groupId: g.id, userId: u.id, scheduledAt: openedAt! }, tx);
    if (data.openToAll === undefined || data.openToAll === current.openToAll) return null;
    return { openToAll: data.openToAll, openedAt };
  });
  if (entry) emitToGroupRoom(g.id, "group:open", { groupId: g.id, openToAll: entry.openToAll, openedAt: openedAtOut(entry) });
  return c.json({ ok: true });
});

/** Poner o cambiar la foto del grupo (solo el dueño; el general muestra el logo de la app). */
groupRoutes.post("/groups/:id/photo", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (g.isGeneral) throw new HTTPException(400, { message: "El chat general usa el logo de la app" });
  if (member?.role !== "owner") throw new HTTPException(403, { message: "Solo el dueño puede cambiar la foto del grupo" });
  await limit(u.id, "upload");
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File)) throw new HTTPException(400, { message: "Falta la foto" });
  if (file.type.startsWith("video/")) throw new HTTPException(400, { message: "La foto del grupo no puede ser un video" });
  if (file.size > MAX_UPLOAD_BYTES) throw new HTTPException(413, { message: "La foto pesa demasiado (máx. 12 MB)" });
  const bytes = await file.arrayBuffer();
  const photoAi = await aiOriginOf(bytes, form.ai);
  let key: string;
  try {
    key = await saveImage(bytes);
  } catch {
    throw new HTTPException(400, { message: "No pudimos leer esa imagen" });
  }
  await db.update(group).set({ photoKey: key, photoAi, photoExplicit: null }).where(eq(group.id, g.id));
  if (g.photoKey) await deleteImageUnlessEvidence(g.photoKey);
  return c.json({ photo: thumbUrl(key), photoAi });
});

/** Sacar la foto del grupo (vuelve a mostrar la inicial). */
groupRoutes.delete("/groups/:id/photo", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (member?.role !== "owner") throw new HTTPException(403, { message: "Solo el dueño puede cambiar la foto del grupo" });
  if (g.photoKey) {
    await db.update(group).set({ photoKey: null, photoAi: null, photoExplicit: null }).where(eq(group.id, g.id));
    await deleteImageUnlessEvidence(g.photoKey);
  }
  return c.json({ photo: null });
});

groupRoutes.delete("/groups/:id", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (g.isGeneral) throw new HTTPException(400, { message: "El chat general no se puede borrar" });
  if (member?.role !== "owner") throw new HTTPException(403, { message: "Solo el dueño puede borrar el grupo" });
  await closeGroup(g.id, "Borrado por su dueño");
  return c.json({ ok: true });
});

// ---------- Solicitudes de ingreso ----------

groupRoutes.post("/groups/:id/requests", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (g.isGeneral) throw new HTTPException(400, { message: "Al general ya pertenecés" });
  if ((await autoHiddenGroups()).has(g.id)) throw new HTTPException(403, { message: "Este grupo está en revisión. Probá más adelante." });
  if (member) throw new HTTPException(400, { message: "Ya sos parte de este grupo" });
  // Si ya te habían invitado, pedir entrar es aceptar la invitación
  if ((await inviteStateFor(u.id, [g.id])).get(g.id) === "invited") {
    await acceptPendingAdmission(g.id, u.id, { kind: "invite" });
    return c.json({ joined: true });
  }
  const state = (await requestStateFor(u.id, [g.id])).get(g.id);
  // A los grupos abiertos, y a "Nadie brinda solo" en las noches fuertes de las fiestas, se entra sin esperar (ver openEntry.ts)
  const entered = await canEnterDirectly(g.id, u.id) && await db.transaction(async (tx) => {
    // Con el grupo bloqueado se vuelve a mirar: si lo acaban de cerrar, este pedido sigue como solicitud
    const active = await lockActiveGroup(tx, g.id);
    if (!isDoorOpen(active)) return false;
    // Nadie revisó este ingreso: si antes era un grupo cerrado, ve desde que se abrió (ver groupHistory.ts)
    await addMember(tx, g.id, u.id, null, new Date(), active.openedAt);
    return true;
  });
  if (entered) {
    forgetMemberCount(g.id);
    syncGroupRoom(u.id, g.id, true);
    // A quien modera se le avisa solo si se resolvió una solicitud: con la puerta abierta puede entrar mucha gente
    if (state?.pending) await notifyAdmissionMods(g.id);
    return c.json({ joined: true });
  }
  if (state?.pending) throw new HTTPException(409, { message: "Ya mandaste una solicitud" });
  if (state?.cooldownUntil) {
    const d = new Date(state.cooldownUntil).toLocaleDateString("es-AR", { day: "numeric", month: "long" });
    throw new HTTPException(429, { message: `Podés volver a pedir ingreso a partir del ${d}` });
  }
  const { message } = parse(z.object({ message: z.string().trim().max(300).optional() }), await c.req.json().catch(() => ({})));
  const id = newId();
  await db.insert(groupJoinRequest).values({ id, groupId: g.id, userId: u.id, message: message || null });
  const mods = await notifyMods(g.id, "group:request", { groupId: g.id });
  for (const m of mods) {
    pushTo(m, { title: "Nueva solicitud de ingreso", body: "Abrí el grupo para revisarla.", url: `/grupos/${g.id}/solicitudes`, tag: `req-${g.id}`, kind: "solicitudes" }).catch(() => {});
  }
  return c.json({ id });
});

/** Cancelar mi solicitud pendiente. */
groupRoutes.delete("/groups/:id/requests/mine", async (c) => {
  const u = c.get("user");
  await db
    .update(groupJoinRequest)
    .set({ status: "cancelled", resolvedAt: new Date() })
    .where(and(
      eq(groupJoinRequest.groupId, c.req.param("id")),
      eq(groupJoinRequest.userId, u.id),
      eq(groupJoinRequest.status, "pending"),
    ));
  await notifyMods(c.req.param("id"), "group:request", { groupId: c.req.param("id") });
  return c.json({ ok: true });
});

/**
 * Solicitudes pendientes (dueño y moderadores), de la más nueva a la más vieja,
 * de a REQUESTS_PAGE por página. Filtros opcionales: con/sin foto pública,
 * cuenta nueva y rango de edad. `total` viene solo en la primera página.
 */
groupRoutes.get("/groups/:id/requests", async (c) => {
  const u = c.get("user");
  const { group: g } = await requireMod(c.req.param("id"), u.id);
  const parsed = requestFilters.safeParse(c.req.query());
  if (!parsed.success) throw new HTTPException(400, { message: "Filtro inválido" });
  const page = await requestPage(g.id, parsed.data);
  if (!page) throw new HTTPException(400, { message: "Página inválida" });
  return c.json(page);
});

/**
 * Aceptar o rechazar muchas solicitudes de una (dueño y moderadores), para grupos con cientos pendientes.
 * Con `ids`, solo las de este grupo que sigan pendientes (las demás se ignoran). Con `filtros`, las más
 * nuevas que coinciden, hasta BULK_MAX; `remaining` dice cuántas quedan para el próximo pedido.
 * Mismos efectos que de a una: membresía, invitaciones cerradas, avisos y período de espera al rechazar.
 */
groupRoutes.post("/groups/:id/requests/bulk", async (c) => {
  const u = c.get("user");
  const { group: g } = await requireMod(c.req.param("id"), u.id);
  const body = parse(bulkInput, await c.req.json().catch(() => null));
  await limit(u.id, "bulkRequests");
  const accept = body.action === "accept";
  const now = new Date();
  const conds = body.ids
    ? [eq(groupJoinRequest.groupId, g.id), eq(groupJoinRequest.status, "pending"), inArray(groupJoinRequest.id, body.ids)]
    : pendingConds(g.id, body.filtros!, now);

  const userIds = await db.transaction(async (tx) => {
    await lockActiveGroup(tx, g.id);
    await lockModerator(tx, g.id, u.id);
    const picked = await tx
      .select({ id: groupJoinRequest.id })
      .from(groupJoinRequest)
      .innerJoin(user, eq(user.id, groupJoinRequest.userId))
      .leftJoin(profile, eq(profile.userId, groupJoinRequest.userId))
      .where(and(...conds))
      .orderBy(desc(groupJoinRequest.createdAt), desc(groupJoinRequest.id))
      .limit(BULK_MAX)
      .for("update", { of: groupJoinRequest });
    if (!picked.length) return [];
    const resolved = await tx
      .update(groupJoinRequest)
      .set({ status: accept ? "accepted" : "rejected", resolvedBy: u.id, resolvedAt: now })
      .where(and(inArray(groupJoinRequest.id, picked.map((r) => r.id)), eq(groupJoinRequest.status, "pending")))
      .returning({ userId: groupJoinRequest.userId });
    const ids = [...new Set(resolved.map((r) => r.userId))];
    if (accept && ids.length) {
      await tx.insert(groupMember).values(ids.map((userId) => ({ groupId: g.id, userId }))).onConflictDoNothing();
      await tx
        .update(groupInvite)
        .set({ status: "accepted", resolvedAt: now })
        .where(and(eq(groupInvite.groupId, g.id), inArray(groupInvite.userId, ids), eq(groupInvite.status, "pending")));
    }
    return ids;
  });

  if (userIds.length) {
    if (accept) {
      forgetMemberCount(g.id);
      for (const id of userIds) {
        syncGroupRoom(id, g.id, true);
        notifyRequestAccepted(g, id);
      }
    } else {
      for (const id of userIds) emitToUser(id, "group:rejected", { groupId: g.id, name: g.name });
    }
    await notifyAdmissionMods(g.id);
  }
  let remaining = 0;
  if (body.filtros) {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(groupJoinRequest)
      .innerJoin(user, eq(user.id, groupJoinRequest.userId))
      .leftJoin(profile, eq(profile.userId, groupJoinRequest.userId))
      .where(and(...pendingConds(g.id, body.filtros, now)));
    remaining = r?.n ?? 0;
  }
  return c.json({ resolved: userIds.length, remaining });
});

groupRoutes.post("/groups/:id/requests/:rid/:decision{accept|reject}", async (c) => {
  const u = c.get("user");
  const { group: g } = await requireMod(c.req.param("id"), u.id);
  const accept = c.req.param("decision") === "accept";
  const applicantId = await db.transaction(async (tx) => {
    await lockActiveGroup(tx, g.id);
    await lockModerator(tx, g.id, u.id);
    const now = new Date();
    const [resolved] = await tx
      .update(groupJoinRequest)
      .set({ status: accept ? "accepted" : "rejected", resolvedBy: u.id, resolvedAt: now })
      .where(and(
        eq(groupJoinRequest.id, c.req.param("rid")),
        eq(groupJoinRequest.groupId, g.id),
        eq(groupJoinRequest.status, "pending"),
      ))
      .returning({ userId: groupJoinRequest.userId });
    if (!resolved) throw new HTTPException(409, { message: "Esa solicitud ya fue resuelta" });
    if (accept) await addMember(tx, g.id, resolved.userId, u.id, now);
    return resolved.userId;
  });
  if (accept) {
    await notifyGroupJoin(g.id, applicantId);
    notifyRequestAccepted(g, applicantId);
  } else {
    emitToUser(applicantId, "group:rejected", { groupId: g.id, name: g.name });
    await notifyAdmissionMods(g.id);
  }
  return c.json({ ok: true });
});

// ---------- Invitaciones ----------
// Dueño y moderadores invitan; la persona invitada elige si entra. Nadie queda adentro sin aceptar.

/** Invitaciones pendientes que puede tener un grupo a la vez (frena las invitaciones masivas). */
const MAX_PENDING_INVITES = 50;

type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Bloquea primero el grupo: aceptar una solicitud y aceptar una invitación pueden modificar las mismas filas en distinto orden. */
async function lockActiveGroup(tx: Transaction, groupId: string) {
  const [active] = await tx.select({
    id: group.id, isGeneral: group.isGeneral, openToAll: group.openToAll, openedAt: group.openedAt, directEntryPaused: group.directEntryPaused,
  }).from(group)
    .where(and(eq(group.id, groupId), isNull(group.removedAt))).for("no key update");
  if (!active) throw new HTTPException(404, { message: "Ese grupo ya no existe" });
  return active;
}

/** Evita que cambie el rol mientras el moderador resuelve el ingreso. */
async function lockModerator(tx: Transaction, groupId: string, userId: string) {
  const [member] = await tx.select({ role: groupMember.role }).from(groupMember)
    .where(and(eq(groupMember.groupId, groupId), eq(groupMember.userId, userId))).for("share");
  if (!canModerate(member?.role)) throw new HTTPException(403, { message: "Solo dueño o moderadores" });
}

/**
 * Suma a alguien al grupo y cierra lo que tenía pendiente dentro de la misma transacción.
 * `historyFrom`: desde cuándo ve los mensajes. Si lo aceptó o lo invitó alguien del grupo, ve todo (null).
 */
async function addMember(tx: Transaction, groupId: string, userId: string, by: string | null, now: Date, historyFrom: Date | null = null) {
  await tx.insert(groupMember).values({ groupId, userId, historyFrom }).onConflictDoNothing();
  await tx
    .update(groupJoinRequest)
    .set({ status: "accepted", resolvedBy: by, resolvedAt: now })
    .where(and(eq(groupJoinRequest.groupId, groupId), eq(groupJoinRequest.userId, userId), eq(groupJoinRequest.status, "pending")));
  await tx
    .update(groupInvite)
    .set({ status: "accepted", resolvedAt: now })
    .where(and(eq(groupInvite.groupId, groupId), eq(groupInvite.userId, userId), eq(groupInvite.status, "pending")));
}

async function notifyGroupJoin(groupId: string, userId: string) {
  forgetMemberCount(groupId);
  syncGroupRoom(userId, groupId, true);
  await notifyAdmissionMods(groupId);
}

function notifyAdmissionMods(groupId: string) {
  return notifyMods(groupId, "group:request", { groupId })
    .catch((error) => console.error("Aviso de ingreso a moderación", { groupId, error }));
}

function notifyRequestAccepted(g: { id: string; name: string }, userId: string) {
  emitToUser(userId, "group:accepted", { groupId: g.id, name: g.name });
  pushTo(userId, { title: "Te aceptaron en un grupo", body: "Ya podés entrar al chat.", url: `/grupos/${g.id}`, tag: `acc-${g.id}`, kind: "solicitudes" }).catch(() => {});
}

type PendingAdmission = { kind: "invite" } | { kind: "request"; moderatorId: string };

/** Al coincidir una solicitud y una invitación, confirma que la anterior siga pendiente. */
async function acceptPendingAdmission(groupId: string, userId: string, pending: PendingAdmission) {
  await db.transaction(async (tx) => {
    await lockActiveGroup(tx, groupId);
    const moderatorId = pending.kind === "request" ? pending.moderatorId : null;
    if (moderatorId !== null) await lockModerator(tx, groupId, moderatorId);
    const source = pending.kind === "invite" ? groupInvite : groupJoinRequest;
    const [row] = await tx.select({ id: source.id }).from(source)
      .where(and(eq(source.groupId, groupId), eq(source.userId, userId), eq(source.status, "pending")))
      .limit(1).for("update");
    if (!row) throw new HTTPException(409, { message: "El ingreso ya se resolvió. Actualizá el grupo." });
    await addMember(tx, groupId, userId, moderatorId, new Date());
  });
  await notifyGroupJoin(groupId, userId);
}

/** Qué pasa entre una persona y un grupo: si ya está, si tiene invitación o solicitud pendiente. */
async function inviteStateFor(userId: string, ids: string[]) {
  const map = new Map<string, "member" | "invited" | "requested" | "declined">();
  if (!ids.length) return map;
  const since = new Date(Date.now() - REAPPLY_DAYS * 86_400_000);
  const [members, invites, requests] = await Promise.all([
    db.select({ groupId: groupMember.groupId }).from(groupMember)
      .where(and(eq(groupMember.userId, userId), inArray(groupMember.groupId, ids))),
    db.select({ groupId: groupInvite.groupId, status: groupInvite.status }).from(groupInvite)
      .where(and(
        eq(groupInvite.userId, userId),
        inArray(groupInvite.groupId, ids),
        or(eq(groupInvite.status, "pending"), and(eq(groupInvite.status, "declined"), gt(groupInvite.resolvedAt, since))),
      )),
    db.select({ groupId: groupJoinRequest.groupId }).from(groupJoinRequest)
      .where(and(eq(groupJoinRequest.userId, userId), inArray(groupJoinRequest.groupId, ids), eq(groupJoinRequest.status, "pending"))),
  ]);
  for (const r of invites) if (!map.has(r.groupId) || r.status === "pending") map.set(r.groupId, r.status === "pending" ? "invited" : "declined");
  for (const r of requests) map.set(r.groupId, "requested");
  for (const r of members) map.set(r.groupId, "member");
  return map;
}

/** Lo mismo que inviteStateFor, pero para varias personas en un solo grupo. */
async function peopleStateIn(groupId: string, userIds: string[]) {
  const map = new Map<string, "member" | "invited" | "requested" | "declined">();
  if (!userIds.length) return map;
  const since = new Date(Date.now() - REAPPLY_DAYS * 86_400_000);
  const [members, invites, requests] = await Promise.all([
    db.select({ userId: groupMember.userId }).from(groupMember)
      .where(and(eq(groupMember.groupId, groupId), inArray(groupMember.userId, userIds))),
    db.select({ userId: groupInvite.userId, status: groupInvite.status }).from(groupInvite)
      .where(and(
        eq(groupInvite.groupId, groupId),
        inArray(groupInvite.userId, userIds),
        or(eq(groupInvite.status, "pending"), and(eq(groupInvite.status, "declined"), gt(groupInvite.resolvedAt, since))),
      )),
    db.select({ userId: groupJoinRequest.userId }).from(groupJoinRequest)
      .where(and(eq(groupJoinRequest.groupId, groupId), inArray(groupJoinRequest.userId, userIds), eq(groupJoinRequest.status, "pending"))),
  ]);
  for (const r of invites) if (!map.has(r.userId) || r.status === "pending") map.set(r.userId, r.status === "pending" ? "invited" : "declined");
  for (const r of requests) map.set(r.userId, "requested");
  for (const r of members) map.set(r.userId, "member");
  return map;
}

/** Los grupos que modero, con el estado de una persona en cada uno (para invitarla desde su perfil). */
groupRoutes.get("/groups/invitable/:uid", async (c) => {
  const u = c.get("user");
  const target = c.req.param("uid");
  const rows = await db
    .select({ id: group.id, name: group.name, photoKey: group.photoKey, photoExplicit: group.photoExplicit })
    .from(groupMember)
    .innerJoin(group, eq(group.id, groupMember.groupId))
    .where(and(eq(groupMember.userId, u.id), inArray(groupMember.role, ["owner", "moderator"]), eq(group.isGeneral, false), isNull(group.removedAt)))
    .orderBy(asc(group.name));
  if (target === u.id || (await blockedWith(u.id)).has(target)) return c.json([]);
  const [states, [p]] = await Promise.all([
    inviteStateFor(target, rows.map((r) => r.id)),
    db.select({ invites: profile.groupInvites }).from(profile).where(eq(profile.userId, target)),
  ]);
  // Si no recibe invitaciones, quedan solo los grupos con algo ya en curso (por ejemplo, un pedido para aceptar)
  return c.json(rows.filter((r) => p?.invites || states.has(r.id))
    .map(({ photoKey, photoExplicit, ...r }) => ({ ...r, photo: thumbUrl(photoKey), ...explicitOut(photoExplicit), state: states.get(r.id) ?? null })));
});

groupRoutes.post("/groups/:id/invites", async (c) => {
  const u = c.get("user");
  const { group: g } = await requireMod(c.req.param("id"), u.id);
  if (g.isGeneral) throw new HTTPException(400, { message: "Al general ya pertenece todo el mundo" });
  if ((await autoHiddenGroups()).has(g.id)) throw new HTTPException(403, { message: "Este grupo está en revisión. Por ahora no se puede invitar." });
  const { userId: target } = parse(z.object({ userId: z.string().min(1) }), await c.req.json().catch(() => ({})));
  if (target === u.id) throw new HTTPException(400, { message: "Ya sos parte de este grupo" });
  const [p] = await db.select({ invites: profile.groupInvites }).from(profile).where(eq(profile.userId, target));
  if (!p || (await blockedWith(u.id)).has(target)) throw new HTTPException(404, { message: "No encontramos a esa persona" });

  const state = (await inviteStateFor(target, [g.id])).get(g.id);
  if (state === "member") throw new HTTPException(409, { message: "Ya es parte del grupo" });
  if (state === "invited") throw new HTTPException(409, { message: "Ya tiene una invitación pendiente" });
  if (state === "declined") throw new HTTPException(429, { message: "Rechazó una invitación hace poco. Esperá unos días para volver a invitarle" });
  if (state === "requested") {
    // Ya había pedido entrar: invitarle es lo mismo que aceptarle
    await acceptPendingAdmission(g.id, target, { kind: "request", moderatorId: u.id });
    notifyRequestAccepted(g, target);
    return c.json({ joined: true });
  }

  // Después de lo anterior: si ya había pedido entrar, se la puede aceptar igual
  if (!p.invites) throw new HTTPException(403, { message: "Eligió no recibir invitaciones a grupos" });

  const [{ n }] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(groupInvite)
    .where(and(eq(groupInvite.groupId, g.id), eq(groupInvite.status, "pending")));
  if (n >= MAX_PENDING_INVITES) {
    throw new HTTPException(429, { message: `El grupo ya tiene ${MAX_PENDING_INVITES} invitaciones sin responder. Esperá a que contesten o cancelá alguna` });
  }
  const id = newId();
  await db.insert(groupInvite).values({ id, groupId: g.id, userId: target, invitedBy: u.id });
  emitToUser(target, "group:invite", { groupId: g.id, name: g.name });
  pushTo(target, { title: "Te invitaron a un grupo", body: "Abrí Grupos para ver la invitación.", url: "/grupos", tag: `inv-${g.id}`, kind: "solicitudes" }).catch(() => {});
  await notifyMods(g.id, "group:request", { groupId: g.id });
  return c.json({ id });
});

groupRoutes.get("/groups/:id/invite-candidates", async (c) => {
  const u = c.get("user");
  const { group: g } = await requireMod(c.req.param("id"), u.id);
  const f = parseInviteFilters(c.req.query());
  await limit(u.id, "inviteSearch");
  const page = await inviteCandidates(c.get("profile")!, g.id, f);
  const states = await peopleStateIn(g.id, page.people.map((p) => p.id));
  return c.json({ ...page, people: page.people.map((p) => ({ ...p, state: states.get(p.id) ?? null })) });
});

/** Invitaciones sin responder de un grupo (dueño y moderadores). */
groupRoutes.get("/groups/:id/invites", async (c) => {
  const u = c.get("user");
  const { group: g } = await requireMod(c.req.param("id"), u.id);
  const rows = await db
    .select()
    .from(groupInvite)
    .where(and(eq(groupInvite.groupId, g.id), eq(groupInvite.status, "pending")))
    .orderBy(desc(groupInvite.createdAt));
  const authors = await authorsFor(rows.map((r) => r.userId));
  return c.json(rows.flatMap((r) => {
    const a = authors.get(r.userId);
    return a ? [{ id: r.id, createdAt: r.createdAt.toISOString(), user: a }] : [];
  }));
});

groupRoutes.delete("/groups/:id/invites/:iid", async (c) => {
  const u = c.get("user");
  const { group: g } = await requireMod(c.req.param("id"), u.id);
  const [row] = await db
    .update(groupInvite)
    .set({ status: "cancelled", resolvedAt: new Date() })
    .where(and(eq(groupInvite.id, c.req.param("iid")), eq(groupInvite.groupId, g.id), eq(groupInvite.status, "pending")))
    .returning();
  if (row) emitToUser(row.userId, "group:invite", { groupId: g.id });
  await notifyMods(g.id, "group:request", { groupId: g.id });
  return c.json({ ok: true });
});

/** Mis invitaciones sin responder. */
export async function invitesOf(userId: string) {
  const rows = await db
    .select({ id: groupInvite.id, invitedBy: groupInvite.invitedBy, createdAt: groupInvite.createdAt, groupId: group.id, name: group.name, description: group.description, photoKey: group.photoKey, photoExplicit: group.photoExplicit })
    .from(groupInvite)
    .innerJoin(group, eq(group.id, groupInvite.groupId))
    .where(and(eq(groupInvite.userId, userId), eq(groupInvite.status, "pending"), isNull(group.removedAt)))
    .orderBy(desc(groupInvite.createdAt));
  const blocked = await blockedWith(userId);
  const visible = rows.filter((r) => !r.invitedBy || !blocked.has(r.invitedBy));
  const counts = await memberCounts(visible.map((r) => r.groupId));
  const authors = await authorsFor(visible.flatMap((r) => (r.invitedBy ? [r.invitedBy] : [])));
  return visible.map((r) => ({
    id: r.id,
    createdAt: r.createdAt.toISOString(),
    group: { id: r.groupId, name: r.name, description: r.description, photo: thumbUrl(r.photoKey), ...explicitOut(r.photoExplicit), memberCount: counts.get(r.groupId) ?? 0 },
    invitedBy: (r.invitedBy && authors.get(r.invitedBy)) || null,
  }));
}

groupRoutes.get("/invites", requireUser, requireProfile, async (c) => c.json(await invitesOf(c.get("user").id)));

groupRoutes.post("/invites/:iid/:decision{accept|decline}", requireUser, requireProfile, async (c) => {
  const u = c.get("user");
  const accept = c.req.param("decision") === "accept";
  const groupId = await db.transaction(async (tx) => {
    const pendingInvite = and(
      eq(groupInvite.id, c.req.param("iid")),
      eq(groupInvite.userId, u.id),
      eq(groupInvite.status, "pending"),
    );
    const [inv] = await tx.select({ groupId: groupInvite.groupId }).from(groupInvite).where(pendingInvite);
    if (!inv) throw new HTTPException(409, { message: "Esa invitación ya no está disponible" });
    await lockActiveGroup(tx, inv.groupId);
    const now = new Date();
    const [resolved] = await tx.update(groupInvite)
      .set({ status: accept ? "accepted" : "declined", resolvedAt: now })
      .where(pendingInvite)
      .returning({ invitedBy: groupInvite.invitedBy });
    if (!resolved) throw new HTTPException(409, { message: "Esa invitación ya no está disponible" });
    if (accept) await addMember(tx, inv.groupId, u.id, resolved.invitedBy, now);
    return inv.groupId;
  });
  if (accept) await notifyGroupJoin(groupId, u.id);
  else await notifyAdmissionMods(groupId);
  emitToUser(u.id, "group:invite", { groupId }); // para que se actualice el contador en sus otras pestañas
  if (accept) return c.json({ groupId });
  return c.json({ ok: true });
});

// ---------- Miembros ----------

/** De a 25, como la grilla de Gente: la información del grupo no trae cientos de integrantes de una. */
const MEMBER_PAGE = 25;

/** Con `q` busca por nombre entre todos los integrantes, no solo en la página que se ve. */
groupRoutes.get("/groups/:id/members", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (!member) throw new HTTPException(403, { message: "No sos parte de este grupo" });
  const offset = parse(z.coerce.number().int().min(0), c.req.query("offset") ?? 0);
  const q = parse(z.string().trim().max(60), c.req.query("q") ?? "");
  if (q) {
    // En General está toda la app: ahí no se busca gente así
    if (g.isGeneral) throw new HTTPException(400, { message: "En este grupo no se puede buscar" });
    await limit(u.id, "groupMemberSearch");
  }
  const named = q
    ? exists(db.select({ one: sql`1` }).from(profile).where(and(eq(profile.userId, groupMember.userId), profileNameMatches(q, "%"))))
    : undefined;
  const rows = await db
    .select()
    .from(groupMember)
    .where(and(eq(groupMember.groupId, g.id), named))
    .orderBy(
      sql`case ${groupMember.role} when 'owner' then 0 when 'moderator' then 1 else 2 end`,
      asc(groupMember.joinedAt),
      asc(groupMember.userId),
    )
    .limit(MEMBER_PAGE + 1)
    .offset(offset);
  const hasMore = rows.length > MEMBER_PAGE;
  const blocked = await blockedWith(u.id);
  const visible = rows.slice(0, MEMBER_PAGE).filter((r) => !blocked.has(r.userId));
  const authors = await authorsFor(visible.map((r) => r.userId));
  return c.json({
    members: visible.flatMap((r) => {
      const a = authors.get(r.userId);
      return a ? [{ ...a, role: r.role as Role, joinedAt: r.joinedAt.toISOString() }] : [];
    }),
    nextOffset: hasMore ? offset + MEMBER_PAGE : null,
  });
});

groupRoutes.get("/groups/:id/mention-candidates", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (!member) throw new HTTPException(403, { message: "No sos parte de este grupo" });
  const query = parse(z.string().trim().max(40), c.req.query("q") ?? "");
  await limit(u.id, "groupMentionSearch");
  return c.json(await searchGroupMentions(g, u.id, query));
});

/** Nombrar o sacar moderadores (solo el dueño). */
groupRoutes.patch("/groups/:id/members/:uid", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (member?.role !== "owner") throw new HTTPException(403, { message: "Solo el dueño puede cambiar roles" });
  const { role } = parse(z.object({ role: z.enum(["moderator", "member"]) }), await c.req.json());
  const target = c.req.param("uid");
  if (target === u.id) throw new HTTPException(400, { message: "No podés cambiar tu propio rol" });
  const [row] = await db
    .update(groupMember)
    .set({ role })
    .where(and(eq(groupMember.groupId, g.id), eq(groupMember.userId, target)))
    .returning();
  if (!row) throw new HTTPException(404, { message: "Esa persona no está en el grupo" });
  emitToUser(target, "group:role", { groupId: g.id, role });
  return c.json({ ok: true });
});

/** Expulsar. Moderadores pueden expulsar miembros; el dueño, a cualquiera. */
groupRoutes.delete("/groups/:id/members/:uid", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await requireMod(c.req.param("id"), u.id);
  if (g.isGeneral) throw new HTTPException(400, { message: "Del general no se puede expulsar: reportá o bloqueá" });
  const target = c.req.param("uid");
  if (target === u.id) throw new HTTPException(400, { message: "Para irte, usá «Salir del grupo»" });
  const [t] = await db
    .select()
    .from(groupMember)
    .where(and(eq(groupMember.groupId, g.id), eq(groupMember.userId, target)));
  if (!t) throw new HTTPException(404, { message: "Esa persona no está en el grupo" });
  if (member.role === "moderator" && t.role !== "member") {
    throw new HTTPException(403, { message: "Solo el dueño puede expulsar a otro moderador" });
  }
  await db.delete(groupMember).where(and(eq(groupMember.groupId, g.id), eq(groupMember.userId, target)));
  forgetMemberCount(g.id);
  // Queda registrado para el período de espera antes de volver a pedir ingreso
  await db.insert(groupJoinRequest).values({
    id: newId(), groupId: g.id, userId: target, status: "removed", resolvedBy: u.id, resolvedAt: new Date(),
  });
  syncGroupRoom(target, g.id, false);
  emitToUser(target, "group:removed", { groupId: g.id, name: g.name });
  return c.json({ ok: true });
});

/** Salir de un grupo. Si se va el dueño, la posta pasa a un moderador o al miembro más antiguo. */
groupRoutes.post("/groups/:id/leave", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (g.isGeneral) throw new HTTPException(400, { message: "Del chat general no se puede salir" });
  if (!member) return c.json({ ok: true });
  await db.delete(groupMember).where(and(eq(groupMember.groupId, g.id), eq(groupMember.userId, u.id)));
  forgetMemberCount(g.id);
  syncGroupRoom(u.id, g.id, false);

  if (member.role === "owner") {
    const [heir] = await db
      .select()
      .from(groupMember)
      .where(eq(groupMember.groupId, g.id))
      .orderBy(sql`case ${groupMember.role} when 'moderator' then 0 else 1 end`, asc(groupMember.joinedAt))
      .limit(1);
    if (heir) {
      await db.update(groupMember).set({ role: "owner" })
        .where(and(eq(groupMember.groupId, g.id), eq(groupMember.userId, heir.userId)));
      await db.update(group).set({ ownerId: heir.userId }).where(eq(group.id, g.id));
      emitToUser(heir.userId, "group:role", { groupId: g.id, role: "owner" });
    } else {
      await closeGroup(g.id, "Se fue la última persona"); // nadie más: el grupo se cierra
    }
  }
  return c.json({ ok: true });
});

// ---------- Mensajes ----------

/** Leí el grupo (lo tengo abierto): deja de contar como no leído en Mis grupos y en la barra de abajo. */
groupRoutes.put("/groups/:id/read", async (c) => {
  const u = c.get("user");
  await limit(u.id, "groupRead");
  await markGroupRead(c.req.param("id"), u.id);
  return c.body(null, 204);
});

/** Historial publicado (sin gente con bloqueo) + mis mensajes en cola. */
groupRoutes.get("/groups/:id/messages", async (c) => {
  const u = c.get("user");
  const groupId = c.req.param("id");
  const [{ member }, blockedSet] = await Promise.all([membership(groupId, u.id), blockedWith(u.id)]);
  if (!member) throw new HTTPException(403, { message: "No sos parte de este grupo" });

  const before = c.req.query("before");
  const after = c.req.query("after");
  const around = c.req.query("around");
  const cursorId = c.req.query("cursorId");
  const blocked = [...blockedSet];
  const conds = [eq(groupMessage.groupId, groupId), eq(groupMessage.status, "published")];
  const visible = visibleTo(member);
  if (visible) conds.push(visible);
  if (blocked.length) conds.push(notInArray(groupMessage.userId, blocked));

  // El ID desempata cuando dos publicaciones comparten el mismo milisegundo.
  const position = sql`(${groupMessage.scheduledAt}, ${groupMessage.id})`;
  const cursor = (date: Date, id: string) => sql`(${date.toISOString()}::timestamptz, ${id}::text)`;
  if (around) {
    const [target] = await db.select().from(groupMessage).where(and(...conds, eq(groupMessage.id, around)));
    if (!target) throw new HTTPException(404, { message: "El mensaje citado ya no está disponible." });
    const pivot = cursor(target.scheduledAt, target.id);
    const [older, newer] = await Promise.all([
      db.select().from(groupMessage).where(and(...conds, sql`${position} < ${pivot}`))
        .orderBy(desc(groupMessage.scheduledAt), desc(groupMessage.id)).limit(25),
      db.select().from(groupMessage).where(and(...conds, sql`${position} > ${pivot}`))
        .orderBy(asc(groupMessage.scheduledAt), asc(groupMessage.id)).limit(26),
    ]);
    return c.json({
      messages: await serializeGroupMessages([...older.slice(0, 24).reverse(), target, ...newer.slice(0, 25)], u.id),
      hasMore: older.length > 24, hasNewer: newer.length > 25,
    });
  }

  const boundary = before ?? after;
  if (boundary !== undefined) {
    const date = new Date(boundary);
    if (!Number.isFinite(date.getTime()) || (before && after) || (after && !cursorId)) {
      throw new HTTPException(400, { message: "Página inválida" });
    }
    if (cursorId) {
      const pivot = cursor(date, cursorId);
      conds.push(after ? sql`${position} > ${pivot}` : sql`${position} < ${pivot}`);
    } else {
      // Las versiones anteriores solo envían la fecha.
      conds.push(lt(groupMessage.scheduledAt, date));
    }
  }
  const order = after ? asc : desc;
  // Los publicados y mi cola, a la vez
  const [rows, queued] = await Promise.all([
    db.select().from(groupMessage).where(and(...conds))
      .orderBy(order(groupMessage.scheduledAt), order(groupMessage.id)).limit(51),
    before || after
      ? Promise.resolve([] as (typeof groupMessage.$inferSelect)[])
      : db.select().from(groupMessage)
          .where(and(eq(groupMessage.groupId, groupId), eq(groupMessage.userId, u.id), eq(groupMessage.status, "queued")))
          .orderBy(asc(groupMessage.scheduledAt)),
  ]);
  const published = rows.slice(0, 50);
  const hasMore = rows.length > 50;
  if (after) return c.json({ messages: await serializeGroupMessages(published, u.id), hasMore, hasNewer: hasMore });

  const [messages, queuedOut] = await Promise.all([
    serializeGroupMessages(published.reverse(), u.id),
    queued.length ? serializeGroupMessages(queued, u.id) : Promise.resolve([]),
  ]);
  return c.json({ messages, queued: queuedOut, hasMore });
});

/** Resuelve el perfil mencionado para quien puede ver el mensaje. */
groupRoutes.get("/groups/:id/messages/:mid/mentions/:start", async (c) => {
  const u = c.get("user");
  const groupId = c.req.param("id");
  const { member } = await membership(groupId, u.id);
  if (!member) return c.notFound();
  const start = Number(c.req.param("start"));
  const [message] = await db.select({
    userId: groupMessage.userId, mentions: groupMessage.mentions,
  }).from(groupMessage).where(and(
    eq(groupMessage.id, c.req.param("mid")),
    eq(groupMessage.groupId, groupId),
    visibleTo(member),
    or(
      eq(groupMessage.status, "published"),
      and(eq(groupMessage.status, "queued"), eq(groupMessage.userId, u.id)),
    ),
  ));
  const mention = message?.mentions.find((entry) => entry.start === start);
  if (!mention || "everyone" in mention) return c.notFound();
  const blocked = await blockedWith(u.id);
  if (blocked.has(message.userId) || blocked.has(mention.userId)) return c.notFound();
  const [target] = await db.select({ id: profile.userId }).from(profile)
    .where(and(eq(profile.userId, mention.userId), isNull(profile.suspendedAt)));
  if (!target) return c.notFound();
  c.header("Cache-Control", "no-store");
  return c.json(target);
});

const bodySchema = z.object({ body: z.string().trim().min(1, "Mensaje vacío").max(1000, "Máximo 1000 caracteres"), mentions: groupMentionsInput });

groupRoutes.post("/groups/:id/messages", async (c) => {
  const u = c.get("user");
  const groupId = c.req.param("id");
  const { group: g, member } = await membership(groupId, u.id);
  if (!member) throw new HTTPException(403, { message: "No sos parte de este grupo" });
  const raw = await c.req.json();
  const { body, mentions } = parse(bodySchema, raw);
  // Encuesta: el texto es la pregunta y van entre 2 y 5 opciones (ver polls.ts)
  const options = raw?.poll === undefined ? null : parse(z.object({ options: pollOptionsInput }), raw.poll).options;
  if (options && body.length > POLL_QUESTION_MAX) {
    throw new HTTPException(400, { message: `La pregunta puede tener hasta ${POLL_QUESTION_MAX} caracteres` });
  }
  // Nada de Telegram ni Zangi en los grupos: es por donde llegan las estafas (ver offPlatformSignal)
  if (offPlatformSignal(body, ...(options ?? []))) throw new HTTPException(400, { message: OFF_PLATFORM_MESSAGE });
  const validMentions = options ? [] : await validateGroupMentions(g, u.id, body, mentions);
  const idempotencyKey = messageKey(c.req.header("Idempotency-Key"));
  const { row, slot } = await db.transaction(async (tx) => {
    await tx.select({ id: group.id }).from(group).where(eq(group.id, groupId)).for("update");
    if (idempotencyKey) {
      const [existing] = await tx.select().from(groupMessage).where(and(eq(groupMessage.userId, u.id), eq(groupMessage.idempotencyKey, idempotencyKey)));
      if (existing && existing.groupId !== groupId) throw new HTTPException(409);
      if (existing) return { row: existing, slot: null };
    }
    // Respuesta a otro mensaje: tiene que ser del mismo grupo y estar publicado
    let replyToId: string | null = null;
    if (typeof raw?.replyToId === "string" && isNightPromptQuote(groupId, raw.replyToId)) {
      replyToId = raw.replyToId; // Contesta una consigna de "Nadie brinda solo"
    } else if (typeof raw?.replyToId === "string" && raw.replyToId) {
      const [orig] = await tx.select({ id: groupMessage.id }).from(groupMessage)
        .where(and(eq(groupMessage.id, raw.replyToId), eq(groupMessage.groupId, groupId), eq(groupMessage.status, "published"), visibleTo(member)));
      if (!orig) throw new HTTPException(400, { message: "Ese mensaje ya no está" });
      replyToId = orig.id;
    }

    // Cuentas nuevas no pueden mandar links en grupos
    const isNew = Date.now() - new Date(u.createdAt).getTime() < g.spamRules.newAccountHours * 3_600_000;
    if (isNew && /(https?:\/\/|www\.|\.[a-z]{2,}\/)/i.test([body, ...(options ?? [])].join("\n"))) {
      throw new HTTPException(400, { message: `Las cuentas nuevas no pueden mandar links en grupos durante las primeras ${g.spamRules.newAccountHours} h` });
    }

    const slot = await nextSlot({ groupId, userId: u.id, userCreatedAt: new Date(u.createdAt), rules: g.spamRules }, tx);
    if (!slot.ok) throw new HTTPException(429, { message: slot.error });

    const now = new Date();
    const publishNow = slot.at.getTime() <= now.getTime();
    const [row] = await tx
      .insert(groupMessage)
      .values({
        id: newId(),
        idempotencyKey,
        groupId,
        userId: u.id,
        body,
        mentions: validMentions,
        replyToId,
        status: publishNow ? "published" : "queued",
        scheduledAt: publishNow ? now : slot.at,
      })
      .onConflictDoNothing({ target: [groupMessage.userId, groupMessage.idempotencyKey] }).returning();
    if (!row) throw new HTTPException(409);
    if (options) await tx.insert(groupPoll).values({ messageId: row.id, options });
    if (publishNow && !g.isGeneral) await markGroupPublished(row, tx);
    return { row, slot };
  });
  const [msg] = await serializeGroupMessages([row], u.id);
  if (!slot) return c.json({ message: msg, reasons: [], intervalSeconds: g.spamRules.intervalSeconds });
  if (row.status === "published") {
    await emitPublishedMessage(msg, row.idempotencyKey);
    notifyGroupMessage(row).catch((e) => console.error("notifyGroupMessage", e));
  }
  else emitToUser(u.id, "group:queued", msg);
  return c.json({ message: msg, reasons: slot.reasons, intervalSeconds: slot.intervalSeconds });
});

// Cortar o reabrir el ingreso directo a "Nadie brinda solo" en el momento, sin reiniciar el API (ver openEntry.ts)
groupRoutes.put("/groups/:id/direct-entry", async (c) => {
  const { group: g } = await requireMod(c.req.param("id"), c.get("user").id);
  if (!hasOpenEntry(g.id)) throw new HTTPException(404, { message: "Hoy este grupo no tiene ingreso directo" });
  const { paused } = parse(z.object({ paused: z.boolean() }), await c.req.json());
  await db.update(group).set({ directEntryPaused: paused }).where(eq(group.id, g.id));
  await notifyMods(g.id, "group:direct-entry", { groupId: g.id, paused });
  return c.json({ paused });
});

groupRoutes.put("/groups/:id/photo-pilot", async (c) => {
  const { group: g } = await requireMod(c.req.param("id"), c.get("user").id);
  if (!groupPhotoPilot(g)) return c.notFound();
  const { paused } = parse(z.object({ paused: z.boolean() }), await c.req.json());
  await db.update(group).set({ photoUploadsPaused: paused }).where(eq(group.id, g.id));
  emitToGroupRoom(g.id, "group:photo-pilot", { groupId: g.id, paused });
  return c.json({ paused });
});

groupRoutes.post("/groups/:id/messages/photo", async (c) => {
  const u = c.get("user");
  const { group: g, member } = await membership(c.req.param("id"), u.id);
  if (!member || !groupPhotoPilot(g)) return c.notFound();
  if (g.photoUploadsPaused) throw new HTTPException(409, { message: "Las fotos de este grupo están en pausa" });
  // Igual que con los links, las cuentas nuevas no mandan fotos. En el piloto el mínimo es el valor por defecto,
  // aunque el grupo lo haya bajado: una cuenta creada para subir algo y desaparecer es el caso más riesgoso.
  const newAccountHours = Math.max(g.spamRules.newAccountHours, DEFAULT_SPAM_RULES.newAccountHours);
  if (Date.now() - new Date(u.createdAt).getTime() < newAccountHours * 3_600_000) {
    throw new HTTPException(403, { message: `Las cuentas nuevas no pueden mandar fotos en grupos durante las primeras ${newAccountHours} h` });
  }
  await limit(u.id, "upload");
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File) || file.type.startsWith("video/")) {
    throw new HTTPException(400, { message: "Elegí una foto" });
  }
  if (file.size > MAX_UPLOAD_BYTES) throw new HTTPException(413, { message: "La foto pesa demasiado" });
  // Primero un control sin bloqueo, para no procesar la imagen si ya se sabe que no entra en la cola
  const early = await nextSlot({ groupId: g.id, userId: u.id, userCreatedAt: new Date(u.createdAt), rules: g.spamRules });
  if (!early.ok) throw new HTTPException(429, { message: early.error });
  const bytes = await file.arrayBuffer();
  // Antes de guardarla, que le borra los metadatos. `ai` lo manda la web si convirtió la foto (HEIC a JPG).
  const photoAi = await aiOriginOf(bytes, form.ai);
  let photoKey: string;
  try {
    photoKey = await saveImage(bytes);
  } catch {
    throw new HTTPException(400, { message: "No pudimos leer esa imagen" });
  }
  const row = await db.transaction(async (tx) => {
    // Mismo bloqueo que los mensajes de texto: así una ráfaga de fotos no pasa el tope de la cola
    const [current] = await tx.select().from(group).where(eq(group.id, g.id)).for("update");
    const [currentMember] = await tx.select().from(groupMember)
      .where(and(eq(groupMember.groupId, g.id), eq(groupMember.userId, u.id))).for("share");
    const [sender] = await tx.select({ suspendedAt: profile.suspendedAt, suspendedUntil: profile.suspendedUntil }).from(profile).where(eq(profile.userId, u.id)).for("share");
    if (!current || current.removedAt || current.photoUploadsPaused || !currentMember || !sender || isSuspended(sender)) {
      throw new HTTPException(409, { message: "Por ahora no podés mandar fotos en este grupo" });
    }
    const slot = await nextSlot({ groupId: g.id, userId: u.id, userCreatedAt: new Date(u.createdAt), rules: current.spamRules }, tx);
    if (!slot.ok) throw new HTTPException(429, { message: slot.error });
    const now = new Date();
    const publishNow = slot.at.getTime() <= now.getTime();
    const [message] = await tx.insert(groupMessage).values({
      id: newId(), groupId: g.id, userId: u.id, body: "", photoKey, photoAi,
      status: publishNow ? "published" : "queued", scheduledAt: publishNow ? now : slot.at,
    }).returning();
    if (publishNow && !current.isGeneral) await markGroupPublished(message, tx);
    return message;
  }).catch(async (error) => {
    await deleteFileDurably(photoKey, "foto de grupo no publicada");
    throw error;
  });
  const [message] = await serializeGroupMessages([row]);
  if (row.status === "published") await emitToGroup(g.id, u.id, "group:message", message);
  else emitToUser(u.id, "group:queued", message);
  return c.json({ message });
});

const PHOTOS_PAGE = 20;

/**
 * Las fotos del grupo, de la más nueva a la más vieja, para pasarlas de corrido. Con las mismas reglas que abrir una
 * (canOpenGroupAttachment): solo para integrantes, y sin las ocultas, las de cuentas suspendidas ni las de bloqueos.
 * - Sin cursor: las últimas.
 * - `around`: una foto, con las que la rodean.
 * - `before` / `after`: las más viejas / más nuevas que esa foto.
 *
 * Para que nadie acapare, de cada seguidilla de una misma persona van solo las dos más nuevas: las demás quedan en el
 * chat. La que se tocó aparece siempre.
 */
groupRoutes.get("/groups/:id/photos", async (c) => {
  const u = c.get("user");
  const groupId = c.req.param("id");
  const [{ group: g, member }, blocked] = await Promise.all([membership(groupId, u.id), blockedWith(u.id)]);
  if (!member || !groupPhotoPilot(g)) return c.notFound();
  const { around, before, after } = parse(z.object({
    around: z.string().max(64).optional(), before: z.string().max(64).optional(), after: z.string().max(64).optional(),
  }), c.req.query());

  const conds = [eq(groupMessage.groupId, groupId), eq(groupMessage.status, "published"), isNotNull(groupMessage.photoKey),
    isNull(groupMessage.photoHiddenAt), sql`not ${activeSuspension()}`];
  const visible = visibleTo(member);
  if (visible) conds.push(visible);
  if (blocked.size) conds.push(notInArray(groupMessage.userId, [...blocked]));
  const position = sql`(${groupMessage.scheduledAt}, ${groupMessage.id})`;
  // Se cuenta sobre todas las que puede ver esta persona, no por página: así da lo mismo desde dónde se pida
  const notHogging = sql`${groupMessage.id} in (
    select id from (
      select ${groupMessage.id} as id, ${groupMessage.userId} as author,
        lag(${groupMessage.userId}, 1) over w as newer_1, lag(${groupMessage.userId}, 2) over w as newer_2
      from ${groupMessage} inner join ${schema.profile} on ${schema.profile.userId} = ${groupMessage.userId}
      where ${and(...conds)}
      window w as (order by ${groupMessage.scheduledAt} desc, ${groupMessage.id} desc)
    ) seen where newer_1 is distinct from author or newer_2 is distinct from author)`;
  const page = async (direction: "older" | "newer", pivot?: SQL) => {
    const order = direction === "older" ? desc : asc;
    const rows = await db.select({ m: groupMessage }).from(groupMessage)
      .innerJoin(schema.profile, eq(schema.profile.userId, groupMessage.userId))
      .where(and(...conds, notHogging, pivot && (direction === "older" ? sql`${position} < ${pivot}` : sql`${position} > ${pivot}`)))
      .orderBy(order(groupMessage.scheduledAt), order(groupMessage.id)).limit(PHOTOS_PAGE + 1);
    const list = rows.slice(0, PHOTOS_PAGE).map((r) => r.m);
    return { list: direction === "older" ? list : list.reverse(), more: rows.length > PHOTOS_PAGE };
  };

  const anchorId = around ?? before ?? after;
  if (!anchorId) {
    const latest = await page("older");
    return c.json({ photos: await serializeGroupMessages(latest.list, u.id), hasOlder: latest.more, hasNewer: false });
  }
  // El cursor es el mensaje, aunque su foto se haya ocultado o borrado mientras se miraban las demás
  const [anchor] = await db.select({ id: groupMessage.id, at: groupMessage.scheduledAt }).from(groupMessage)
    .where(and(eq(groupMessage.id, anchorId), eq(groupMessage.groupId, groupId), visible));
  if (!anchor) throw new HTTPException(404, { message: "Esa foto ya no está disponible." });
  const pivot = sql`(${anchor.at.toISOString()}::timestamptz, ${anchor.id}::text)`;
  const empty = { list: [] as (typeof groupMessage.$inferSelect)[], more: false };
  const [newer, own, older] = await Promise.all([
    before ? empty : page("newer", pivot),
    around ? db.select({ m: groupMessage }).from(groupMessage).innerJoin(schema.profile, eq(schema.profile.userId, groupMessage.userId))
      .where(and(...conds, eq(groupMessage.id, anchor.id))) : [],
    after ? empty : page("older", pivot),
  ]);
  const photos = await serializeGroupMessages([...newer.list, ...own.map((r) => r.m), ...older.list], u.id);
  return c.json({ photos, hasNewer: newer.more, hasOlder: older.more });
});

groupRoutes.get("/groups/:id/messages/:mid/photo", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const groupId = c.req.param("id");
  const messageId = c.req.param("mid");
  const viewer = c.get("user").id;
  const key = await canOpenGroupAttachment("photo", groupId, messageId, viewer);
  if (!key) return c.notFound();
  // A quien no la mandó le llega con su nombre escrito en la foto (ver viewerMark.ts)
  const [sent] = await db.select({ userId: groupMessage.userId }).from(groupMessage).where(eq(groupMessage.id, messageId));
  const read = () => readImage(key);
  const body = sent?.userId === viewer
    ? await read()
    : await markedPhoto({ fileKey: key, label: await heldLabel(viewer, viewerLabel), keep: true, read });
  // El estado puede cambiar mientras se lee y se marca la foto.
  if (!body || await canOpenGroupAttachment("photo", groupId, messageId, viewer) !== key) return c.notFound();
  return c.body(new Uint8Array(body), 200, { "Content-Type": "image/webp" });
});

groupRoutes.put("/groups/:id/audio-pilot", async (c) => {
  const { group: g } = await requireMod(c.req.param("id"), c.get("user").id);
  if (!groupAudioPilot(g)) return c.notFound();
  const { paused } = parse(z.object({ paused: z.boolean() }), await c.req.json());
  await db.update(group).set({ audioUploadsPaused: paused }).where(eq(group.id, g.id));
  emitToGroupRoom(g.id, "group:audio-pilot", { groupId: g.id, paused });
  return c.json({ ok: true });
});

groupRoutes.post("/groups/:id/messages/audio", async (c) => {
  const u = c.get("user");
  const groupId = c.req.param("id");
  const { group: g, member } = await membership(groupId, u.id);
  if (!member || !groupAudioPilot(g)) return c.notFound();
  const idempotencyKey = messageKey(c.req.header("Idempotency-Key"));
  if (!idempotencyKey) throw new HTTPException(400, { message: "Falta la clave de envío" });
  const prior = and(eq(groupMessage.userId, u.id), eq(groupMessage.idempotencyKey, idempotencyKey));
  const [existing] = await db.select().from(groupMessage).where(prior);
  if (existing) {
    if (existing.groupId !== groupId || !existing.audioKey) throw new HTTPException(409);
    const [message] = await serializeGroupMessages([existing], u.id);
    return c.json({ message });
  }
  if (g.audioUploadsPaused) throw new HTTPException(409, { message: "El envío de audios está en pausa" });
  const newAccountHours = Math.max(g.spamRules.newAccountHours, DEFAULT_SPAM_RULES.newAccountHours);
  if (Date.now() - u.createdAt.getTime() < newAccountHours * 3_600_000) {
    throw new HTTPException(403, { message: `Las cuentas nuevas pueden mandar audios después de ${newAccountHours} h` });
  }
  await limit(u.id, "upload");
  const form = await c.req.parseBody();
  const file = form.file;
  if (!(file instanceof File) || !file.size) throw new HTTPException(400, { message: "Falta la nota de voz" });
  if (file.size > GROUP_AUDIO_MAX_BYTES) throw new HTTPException(413, { message: "La nota de voz pesa demasiado" });
  const replyToId = typeof form.replyToId === "string" && form.replyToId ? form.replyToId : null;
  const early = await nextSlot({ groupId, userId: u.id, userCreatedAt: u.createdAt, rules: g.spamRules });
  if (!early.ok) throw new HTTPException(429, { message: early.error });
  const audio = await saveGroupAudio(Buffer.from(await file.arrayBuffer())).catch((error) => {
    if (error instanceof AudioBusyError) throw new HTTPException(503, { message: error.message });
    throw new HTTPException(400, { message: `No se pudo leer la nota. Probá grabar una de hasta ${GROUP_AUDIO_MAX_SECONDS} segundos.` });
  });
  const { row, fresh } = await db.transaction(async (tx) => {
    const [current] = await tx.select().from(group).where(eq(group.id, groupId)).for("update");
    const [currentMember] = await tx.select({ historyFrom: groupMember.historyFrom }).from(groupMember)
      .where(and(eq(groupMember.groupId, groupId), eq(groupMember.userId, u.id))).for("share");
    const [sender] = await tx.select({ suspendedAt: profile.suspendedAt, suspendedUntil: profile.suspendedUntil }).from(profile).where(eq(profile.userId, u.id)).for("share");
    if (!current || current.removedAt || !groupAudioPilot(current) || !currentMember || !sender || isSuspended(sender)) {
      throw new HTTPException(403);
    }
    const [retry] = await tx.select().from(groupMessage).where(prior);
    if (retry) {
      if (retry.groupId !== groupId || !retry.audioKey) throw new HTTPException(409);
      return { row: retry, fresh: false };
    }
    if (current.audioUploadsPaused) throw new HTTPException(409, { message: "El envío de audios está en pausa" });
    if (replyToId && !isNightPromptQuote(groupId, replyToId)) {
      const [quoted] = await tx.select({ id: groupMessage.id }).from(groupMessage).where(and(
        eq(groupMessage.id, replyToId), eq(groupMessage.groupId, groupId), eq(groupMessage.status, "published"), visibleTo(currentMember),
      ));
      if (!quoted) throw new HTTPException(400, { message: "Ese mensaje ya no está" });
    }
    const slot = await nextSlot({ groupId, userId: u.id, userCreatedAt: u.createdAt, rules: current.spamRules }, tx);
    if (!slot.ok) throw new HTTPException(429, { message: slot.error });
    const now = new Date();
    const publishNow = slot.at <= now;
    const [row] = await tx.insert(groupMessage).values({
      id: newId(), idempotencyKey, groupId, userId: u.id, body: "", replyToId,
      audioKey: audio.key, audioSeconds: audio.seconds,
      status: publishNow ? "published" : "queued", scheduledAt: publishNow ? now : slot.at,
    }).onConflictDoNothing({ target: [groupMessage.userId, groupMessage.idempotencyKey] }).returning();
    if (!row) throw new HTTPException(409);
    if (publishNow) await markGroupPublished(row, tx);
    return { row, fresh: true };
  }).catch(async (error) => {
    await deleteFileDurably(audio.key, "audio de grupo no publicado");
    throw error;
  });
  if (!fresh) await deleteFileDurably(audio.key, "audio de grupo duplicado");
  const [message] = await serializeGroupMessages([row], u.id);
  if (fresh && row.status === "published") {
    await emitPublishedMessage(message, row.idempotencyKey);
    void notifyGroupMessage(row).catch((error) => console.error("notifyGroupMessage", error));
  } else if (fresh) emitToUser(u.id, "group:queued", message);
  return c.json({ message });
});

groupRoutes.get("/groups/:id/messages/:mid/audio", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const groupId = c.req.param("id");
  if (!groupAudioPilot({ id: groupId, isGeneral: groupId === "general" })) return c.notFound();
  const messageId = c.req.param("mid");
  const viewer = c.get("user").id;
  const key = await canOpenGroupAttachment("audio", groupId, messageId, viewer);
  if (!key) return c.notFound();
  const source = await groupAudioFile(key);
  if (!source || await canOpenGroupAttachment("audio", groupId, messageId, viewer) !== key) return c.notFound();
  return serveRangedMedia(c.req.header("range"), source, "audio/mp4");
});

/**
 * Tu audio para guardar o compartir: un video con la onda, "qule.ar" y tus datos. Solo el de quien lo grabó: la voz
 * identifica a una persona y el sonido se separa fácil de la marca (discusión #395).
 */
groupRoutes.get("/groups/:id/messages/:mid/audio/video", async (c) => {
  c.header("Cache-Control", "private, no-store");
  const groupId = c.req.param("id");
  if (!groupAudioPilot({ id: groupId, isGeneral: groupId === "general" })) return c.notFound();
  const messageId = c.req.param("mid");
  const viewer = c.get("user").id;
  const key = await canOpenGroupAttachment("audio", groupId, messageId, viewer);
  if (!key) return c.notFound();
  const [own] = await db.select({ id: schema.groupMessage.id }).from(schema.groupMessage)
    .where(and(eq(schema.groupMessage.id, messageId), eq(schema.groupMessage.userId, viewer)));
  if (!own) throw new HTTPException(403, { message: "Solo podés guardar tus propios audios." });
  await limit(viewer, "audioSave");
  const video = await groupAudioVideo(key, await viewerLabel(viewer, { time: true })).catch((error) => {
    if (error instanceof AudioBusyError) throw new HTTPException(503, { message: error.message });
    throw error;
  });
  // Mientras se armaba, lo pueden haber borrado u ocultado
  if (!video || await canOpenGroupAttachment("audio", groupId, messageId, viewer) !== key) return c.notFound();
  return c.body(new Uint8Array(video), 200, { "Content-Type": "video/mp4", "Content-Disposition": 'attachment; filename="audio-qule-ar.mp4"' });
});

/** Editar un mensaje propio mientras está en cola. */
groupRoutes.patch("/groups/:id/messages/:mid", async (c) => {
  const u = c.get("user");
  const { body, mentions } = parse(bodySchema, await c.req.json());
  if (offPlatformSignal(body)) throw new HTTPException(400, { message: OFF_PLATFORM_MESSAGE });
  const [poll] = await db.select({ id: groupPoll.messageId }).from(groupPoll).where(eq(groupPoll.messageId, c.req.param("mid")));
  if (poll && body.length > POLL_QUESTION_MAX) {
    throw new HTTPException(400, { message: `La pregunta puede tener hasta ${POLL_QUESTION_MAX} caracteres` });
  }
  let validMentions: NonNullable<typeof mentions> = [];
  if (!poll && mentions?.length) {
    const { group: g, member } = await membership(c.req.param("id"), u.id);
    if (member) validMentions = await validateGroupMentions(g, u.id, body, mentions);
  }
  const [row] = await db
    .update(groupMessage)
    .set({ body, mentions: validMentions })
    .where(and(
      eq(groupMessage.id, c.req.param("mid")),
      eq(groupMessage.groupId, c.req.param("id")),
      isNull(groupMessage.photoKey),
      isNull(groupMessage.audioKey),
      eq(groupMessage.userId, u.id),
      eq(groupMessage.status, "queued"),
    ))
    .returning();
  if (!row) throw new HTTPException(409, { message: "Ese mensaje ya salió" });
  const [msg] = await serializeGroupMessages([row], u.id);
  emitToUser(u.id, "group:queued", msg);
  return c.json({ message: msg });
});

/** Cancelar (si está en cola) o borrar (si ya salió). Dueño y moderadores pueden borrar mensajes de otros. */
groupRoutes.delete("/groups/:id/messages/:mid", async (c) => {
  const u = c.get("user");
  const groupId = c.req.param("id");
  const [row] = await db
    .select()
    .from(groupMessage)
    .where(and(eq(groupMessage.id, c.req.param("mid")), eq(groupMessage.groupId, groupId)));
  if (!row) return c.notFound();
  const mine = row.userId === u.id;
  if (!mine) {
    const { member } = await membership(groupId, u.id);
    if (!canModerate(member?.role) || row.status !== "published") {
      throw new HTTPException(403, { message: "No podés borrar ese mensaje" });
    }
  }
  const cancelOnly = c.req.query("onlyQueued") === "1";
  if (cancelOnly && !mine) throw new HTTPException(403);
  if (cancelOnly && row.status === "published") throw new HTTPException(409, { message: "El mensaje ya se publicó." });
  if (row.status === "queued" && mine) {
    // Borrado de verdad: no queda el texto (si alguien lo había reportado, la copia está en el reporte)
    const [cancelled] = await db.update(groupMessage).set({ status: "cancelled", body: "", mentions: [], photoKey: null, audioKey: null, audioSeconds: null })
      .where(and(eq(groupMessage.id, row.id), eq(groupMessage.status, "queued")))
      .returning({ id: groupMessage.id });
    if (!cancelled) {
      const [current] = await db.select({ status: groupMessage.status }).from(groupMessage).where(eq(groupMessage.id, row.id));
      if (current?.status === "published") throw new HTTPException(409, { message: "El mensaje ya se publicó." });
      return c.json({ ok: true });
    }
    if (row.photoKey) await deleteImageUnlessEvidence(row.photoKey);
    if (row.audioKey) await deleteImageUnlessEvidence(row.audioKey);
    await dropPolls([row.id]);
    emitToUser(u.id, "group:cancelled", { id: row.id, groupId: row.groupId });
  } else if (row.status === "published") {
    await db.update(groupMessage).set({ status: "deleted", body: "", mentions: [], photoKey: null, audioKey: null, audioSeconds: null }).where(eq(groupMessage.id, row.id));
    if (row.photoKey) await deleteImageUnlessEvidence(row.photoKey);
    if (row.audioKey) await deleteImageUnlessEvidence(row.audioKey);
    await db.delete(schema.reaction).where(eq(schema.reaction.messageId, row.id));
    await dropPolls([row.id]);
    await emitToGroup(row.groupId, row.userId, "group:deleted", { id: row.id, groupId: row.groupId });
  }
  return c.json({ ok: true });
});

// ---------- Encuestas ----------

/**
 * Votar en una encuesta, cambiar el voto o sacarlo (option = null). Un voto por miembro.
 * Al grupo le llegan en vivo solo los totales: nunca quién votó qué.
 */
groupRoutes.put("/groups/:id/polls/:mid/vote", async (c) => {
  const u = c.get("user");
  const groupId = c.req.param("id");
  const messageId = c.req.param("mid");
  const { member } = await membership(groupId, u.id);
  if (!member) throw new HTTPException(403, { message: "No sos parte de este grupo" });
  const { option } = parse(z.object({ option: z.number().int().min(0).nullable() }), await c.req.json().catch(() => ({})));
  const [row] = await db.select({ userId: groupMessage.userId, options: groupPoll.options }).from(groupMessage)
    .innerJoin(groupPoll, eq(groupPoll.messageId, groupMessage.id))
    .where(and(eq(groupMessage.id, messageId), eq(groupMessage.groupId, groupId), eq(groupMessage.status, "published"), visibleTo(member)));
  if (!row) throw new HTTPException(404, { message: "Esa encuesta ya no está" });
  // Quien tiene un bloqueo con quien la creó no la ve, así que tampoco puede votar
  if ((await blockedWith(u.id)).has(row.userId)) throw new HTTPException(404, { message: "Esa encuesta ya no está" });
  if (option !== null && option >= row.options.length) throw new HTTPException(400, { message: "Esa opción no existe" });
  await limit(u.id, "pollVote");

  const mine = and(eq(groupPollVote.messageId, messageId), eq(groupPollVote.userId, u.id));
  if (option === null) await db.delete(groupPollVote).where(mine);
  else {
    await db.insert(groupPollVote).values({ messageId, userId: u.id, option })
      .onConflictDoUpdate({ target: [groupPollVote.messageId, groupPollVote.userId], set: { option, createdAt: new Date() } });
  }
  const totals = await pollTotals(messageId);
  if (!totals) throw new HTTPException(404, { message: "Esa encuesta ya no está" });
  // A quienes ven la encuesta (sin bloqueo con quien la creó), como el mensaje
  await emitToGroup(groupId, row.userId, "group:poll", { groupId, messageId, ...totals });
  return c.json({ ...totals, myVote: option });
});
