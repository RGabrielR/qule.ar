import { MINOR_REASONS, URGENT_REASONS, isMinorReason } from "@mortero/shared/reports";
import { GENERAL_PACE_SECONDS, GENERAL_PACES } from "@mortero/shared/generalPace";
import { formatSuspensionHours, isShortSuspension, MAX_SUSPENSION_AMOUNT, SHORT_SUSPENSION_DAYS, SUSPENSION_UNITS, type SuspensionDuration } from "@mortero/shared/suspension";
import { DM_EVENTS } from "@mortero/shared/realtime";
// Notificaciones push y panel de moderación.
import { and, desc, eq, inArray, isNotNull, isNull, ne, notInArray, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import sharp from "sharp";
import { z } from "zod";
import { db, schema } from "../db/index.js";
import { DEFAULT_SPAM_RULES } from "../db/schema.js";
import { env } from "../env.js";
import { authorsFor, newId, requireProfile, requireUser, type AppEnv } from "../lib.js";
import { pushEnabled, pushTo, vapidPublicKey } from "../push.js";
import { disconnectUser, emitToGroup, emitToGroupRoom, emitToUser } from "../realtime.js";
import { groupAudioFile, isGroupAudioKey, readImage, readReportCapture } from "../storage.js";
import { serveRangedMedia } from "../rangedMedia.js";
import { AUTO_DETAILS_PREFIX, autoHiddenGroups, autoHiddenUsers, deleteImageUnlessEvidence, isUrgent, releaseEvidence, REMOVED_GROUP_DAYS } from "../moderation.js";
import { canVerifyReportPhoto, reportPhotoRoutes, requireVerifiedPhotoAction } from "./reportPhotos.js";
import { removeGroup } from "./groups.js";
import { alertKey, dismissableReportsBy, mutedReporterList, mutedReporters, REPORT_SPAM_IGNORED, reportCounts, REPORTS_MUTED, REPORTS_UNMUTED, reportSpamAlerts, resolveAlert, resolveMuted } from "../reportSpam.js";
import { AUTO_SUSPENDED, pendingAutoSuspensions } from "../autoSuspend.js";
import { keepEvidence, purgeSuspendedContent } from "../suspension.js";
import { blockSignups, confirmSignupBlocks, releaseSignupBlocks } from "../signupBlock.js";
import { activeSuspension, isSuspended, suspensionEnd } from "../suspensionStatus.js";
import { appealReviewedMail, sendMail, suspendedMail } from "../mail.js";
import { accessFor, grant, GRANTABLE_PERMISSIONS, isOwner, logAction, moderates, MODERATION_PERMISSIONS, notifyStaff, ownerIds, requireAccess, staffIdsWith } from "../staff.js";
import { dropPolls } from "../polls.js";
import { deleteAccount } from "../deleteAccount.js";
import { forgetSessions } from "../sessionCache.js";
import { GROUP_PHOTO_REPORT_BODY, isAudioReport } from "../groupAttachments.js";
import { explicitAdminRoutes } from "./explicitAdmin.js";

const { report, profile, session, groupMessage, directMessage, conversation, pushSubscription, user, group, appeal, staffPermission, modAction, reportMute, story } = schema;

export const adminRoutes = new Hono<AppEnv>();

// ---------- Push ----------

adminRoutes.get("/push/key", requireUser, (c) => c.json({ enabled: pushEnabled, key: vapidPublicKey }));

const subInput = z.object({
  endpoint: z.url().max(1000),
  keys: z.object({ p256dh: z.string().max(200), auth: z.string().max(100) }),
});

adminRoutes.post("/push/subscribe", requireUser, requireProfile, async (c) => {
  const u = c.get("user");
  const r = subInput.safeParse(await c.req.json());
  if (!r.success) throw new HTTPException(400, { message: "Suscripción inválida" });
  const { endpoint, keys } = r.data;
  const origin = new URL(env.APP_URL).origin;
  await db
    .insert(pushSubscription)
    .values({ id: newId(), userId: u.id, endpoint, p256dh: keys.p256dh, auth: keys.auth, origin })
    .onConflictDoUpdate({ target: pushSubscription.endpoint, set: { userId: u.id, p256dh: keys.p256dh, auth: keys.auth, origin } });
  // Las suscripciones son por dominio: si esta persona las había activado en una dirección anterior
  // (el link provisorio), esas se borran para que no le lleguen los avisos repetidos.
  await db.delete(pushSubscription).where(and(
    eq(pushSubscription.userId, u.id),
    or(isNull(pushSubscription.origin), ne(pushSubscription.origin, origin)),
  ));
  return c.json({ ok: true });
});

/** Manda una notificación de prueba a todos tus dispositivos. Devuelve a cuántos llegó. */
adminRoutes.post("/push/test", requireUser, async (c) => {
  const u = c.get("user");
  const sent = await pushTo(u.id, { title: "Notificación de prueba", body: "¡Listo! Así te van a llegar los avisos.", url: "/yo", tag: "prueba", always: true });
  return c.json({ sent });
});

adminRoutes.delete("/push/subscribe", requireUser, async (c) => {
  const u = c.get("user");
  const { endpoint } = z.object({ endpoint: z.string() }).parse(await c.req.json());
  await db.delete(pushSubscription).where(and(eq(pushSubscription.endpoint, endpoint), eq(pushSubscription.userId, u.id)));
  return c.json({ ok: true });
});

// ---------- Moderación ----------
// Cada ruta pide su permiso (ver staff.ts). Para entrar al panel alcanza con tener alguno.

adminRoutes.use("/admin/*", requireUser, requireAccess("owner", ...MODERATION_PERMISSIONS));

adminRoutes.route("/admin/reports/:id/photo-verification", reportPhotoRoutes);
// Corregir la marca de fotos explícitas (no es un reporte ni una medida)
adminRoutes.route("/admin/explicit", explicitAdminRoutes);

adminRoutes.get("/admin/stats", async (c) => {
  const count = async (q: Promise<{ n: number }[]>) => (await q)[0]?.n ?? 0;
  return c.json({
    users: await count(db.select({ n: sql<number>`count(*)::int` }).from(profile)),
    groups: await count(db.select({ n: sql<number>`count(*)::int` }).from(group)),
    openReports: await count(db.select({ n: sql<number>`count(*)::int` }).from(report).where(eq(report.status, "open"))),
    suspended: await count(db.select({ n: sql<number>`count(*)::int` }).from(profile).where(activeSuspension())),
    openAppeals: await count(db.select({ n: sql<number>`count(*)::int` }).from(appeal).where(eq(appeal.status, "open"))),
  });
});

/** Reportes, con el mensaje reportado (si hay) y el historial de la persona reportada. */
adminRoutes.get("/admin/reports", requireAccess("reports", "sanctions"), async (c) => {
  // Quién reportó solo lo ve la administración general: al resto no le hace falta para decidir
  const actor = c.get("user").id;
  const access = await accessFor(c.get("user"));
  const owner = access.includes("owner");
  const canVerifyPhotos = access.includes("reports") && access.includes("photoVerification");
  const status = c.req.query("status") === "closed" ? "closed" : "open";
  const rows = await db
    .select()
    .from(report)
    .where(status === "open" ? eq(report.status, "open") : inArray(report.status, ["dismissed", "actioned"]))
    .orderBy(desc(report.createdAt))
    // Los abiertos van todos (el panel los agrupa y filtra); de los resueltos, los últimos 300
    .limit(status === "open" ? 1000 : 300);
  // Quien reportó o fue reportado puede haber borrado su cuenta: el reporte queda, sin la cuenta
  const ids = (xs: (string | null)[]) => xs.filter((x): x is string => x != null);
  const people = await authorsFor(ids(rows.flatMap((r) => [r.reporterId, r.targetUserId])), { realAge: true });
  const targets = [...new Set(ids(rows.map((r) => r.targetUserId)))];
  const profiles = targets.length ? await db.select().from(profile).where(inArray(profile.userId, targets)) : [];
  const suspended = new Map(profiles.filter((p) => isSuspended(p)).map((p) => [p.userId, p]));
  const totals = targets.length
    ? await db.select({ id: report.targetUserId, n: sql<number>`count(*)::int` }).from(report)
        .where(inArray(report.targetUserId, targets)).groupBy(report.targetUserId)
    : [];
  const totalBy = new Map(totals.map((t) => [t.id ?? "", t.n]));

  const hidden = await autoHiddenUsers();
  const autoSuspend = await pendingAutoSuspensions();
  const hiddenGroups = await autoHiddenGroups();
  // Grupos reportados (pueden estar dados de baja: moderación los sigue viendo)
  const gids = [...new Set(rows.flatMap((r) => (r.groupId ? [r.groupId] : [])))];
  const groupRows = gids.length ? await db.select().from(group).where(inArray(group.id, gids)) : [];
  const groupCounts = gids.length
    ? await db.select({ id: schema.groupMember.groupId, n: sql<number>`count(*)::int` }).from(schema.groupMember)
        .where(inArray(schema.groupMember.groupId, gids)).groupBy(schema.groupMember.groupId)
    : [];
  const groupsById = new Map(groupRows.map((g) => [g.id, g]));
  const groupMembers = new Map(groupCounts.map((x) => [x.id, x.n]));
  // Sobre qué es cada reporte: un grupo, una persona o (si la cuenta se borró) solo ese reporte.
  // El panel junta los reportes con el mismo tema, así varios reportes de lo mismo se ven en una sola tarjeta.
  const subjectOf = (r: typeof rows[number]) => {
    if (r.messageKind === "group" && r.messageId) {
      if (isAudioReport(r)) return `audio:${r.messageId}`;
      if (r.messageBody === GROUP_PHOTO_REPORT_BODY) return `foto:${r.messageId}`;
    }
    // Cada historia es su propio tema: varias personas pueden reportar la misma foto.
    if (r.messageKind === "story" && r.messageId) return `s:${r.messageId}`;
    return r.groupId ? `g:${r.groupId}` : r.targetUserId ? `u:${r.targetUserId}` : `r:${r.id}`;
  };
  // Cuántas personas distintas reportaron cada tema (sin decir quiénes: eso solo lo ve la administración general)
  // Las cuentas cuyos reportes no cuentan (ver reportSpam.ts) no suman: sus reportes se ven, marcados
  const muted = await mutedReporters();
  const reportersBySubject = new Map<string, Set<string>>();
  for (const r of rows) {
    if (r.reporterId && muted.has(r.reporterId) && !isMinorReason(r.reason)) continue;
    const key = subjectOf(r);
    const set = reportersBySubject.get(key) ?? new Set<string>();
    set.add(r.reporterId ?? `auto:${r.id}`);
    reportersBySubject.set(key, set);
  }
  // Los mensajes reportados, de una sola vez (no uno por reporte)
  const msgIds = (kind: string) => [...new Set(rows.flatMap((r) => (r.messageId && r.messageKind === kind ? [r.messageId] : [])))];
  const gmIds = msgIds("group");
  const dmIds = msgIds("dm");
  const storyIds = msgIds("story");
  const groupMsgs = new Map((gmIds.length ? await db.select().from(groupMessage).where(inArray(groupMessage.id, gmIds)) : []).map((m) => [m.id, m]));
  const directMsgs = new Map((dmIds.length ? await db.select().from(directMessage).where(inArray(directMessage.id, dmIds)) : []).map((m) => [m.id, m]));
  const stories = new Map((storyIds.length ? await db.select().from(story).where(inArray(story.id, storyIds)) : []).map((s) => [s.id, s]));
  const out = [];
  for (const r of rows) {
    // El mensaje reportado: si ya se borró, se muestra la copia que guardó el reporte
    let message: { body: string | null; photo: boolean; deleted: boolean; hidden?: boolean; audio?: boolean; audioEvidence?: boolean } | null = null;
    if (r.messageId && r.messageKind === "group") {
      const m = groupMsgs.get(r.messageId);
      const deleted = !m || m.status === "deleted";
      const audioEvidence = isAudioReport(r);
      const audio = Boolean(m?.audioKey || audioEvidence);
      message = {
        body: audio ? null : deleted ? r.messageBody : m.body,
        photo: Boolean(m?.photoKey) || (!audio && r.evidenceKeys.length > 0),
        deleted,
        ...(audio && { audio, audioEvidence }),
        ...((m?.photoKey && m.photoHiddenAt || m?.audioKey && m.audioHiddenAt) && { hidden: true }),
      };
    } else if (r.messageId && r.messageKind === "dm") {
      const m = directMsgs.get(r.messageId);
      message = m
        ? { body: m.body, photo: Boolean(m.photoKey) || r.evidenceKeys.length > 0, deleted: false }
        : { body: r.messageBody, photo: r.evidenceKeys.length > 0, deleted: true };
    } else if (r.messageId && r.messageKind === "story") {
      const s = stories.get(r.messageId);
      const expired = !s || s.expiresAt.getTime() <= Date.now();
      message = {
        body: null,
        photo: r.evidenceKeys.length > 0,
        deleted: expired || Boolean(s?.hiddenAt),
        ...(s?.hiddenAt && { hidden: true }),
      };
    }
    const tid = r.targetUserId ?? "";
    out.push({
      id: r.id,
      subject: subjectOf(r),
      subjectReporters: reportersBySubject.get(subjectOf(r))?.size ?? 0,
      reporterMuted: Boolean(r.reporterId && muted.has(r.reporterId)),
      reason: r.reason,
      details: r.details,
      // Reporte de una persona (sin mensaje): copia del texto reportado, por ejemplo el de su "para ya"
      profileText: !r.messageId && !r.groupId ? r.messageBody : null,
      status: r.status,
      resolution: r.resolution,
      createdAt: r.createdAt.toISOString(),
      messageId: r.messageId,
      messageKind: r.messageKind,
      message,
      reporter: owner ? (r.reporterId && people.get(r.reporterId)) || null : null,
      reporterHidden: !owner,
      // Cuenta borrada: id null (no se puede suspender) y el nombre que tenía al reportarla
      target: r.groupId
        ? null
        : people.get(tid) ?? { id: null, name: r.targetName ? `${r.targetName} (cuenta borrada)` : "Cuenta borrada", age: 0, photo: null },
      // Reporte de un grupo: cómo está ahora (puede estar dado de baja)
      group: r.groupId
        ? (() => {
            const g = r.groupId ? groupsById.get(r.groupId) : undefined;
            return {
              id: g?.id ?? null,
              name: g?.name ?? r.targetName ?? "Grupo borrado",
              description: g?.description ?? null,
              memberCount: g ? groupMembers.get(g.id) ?? 0 : 0,
              removedAt: g?.removedAt?.toISOString() ?? null,
              autoHidden: g ? hiddenGroups.has(g.id) : false,
            };
          })()
        : null,
      // Sin persona que lo mande: lo generó la app (palabras que sugieren menores)
      automatic: !r.reporterId && (r.details ?? "").startsWith(AUTO_DETAILS_PREFIX),
      targetSuspendedAt: suspended.get(tid)?.suspendedAt?.toISOString() ?? null,
      targetSuspendedUntil: suspended.get(tid)?.suspendedUntil?.toISOString() ?? null,
      targetReportCount: totalBy.get(tid) ?? 0,
      evidenceFiles: r.evidenceKeys.length + Number(Boolean(r.captureKey)),
      // Cuántas fotos se pueden mirar pixeladas (ver /admin/reports/:id/photos/:n). Las de menores no se muestran.
      photos: reportPhotoKeys(r, r.messageKind === "group" ? groupMsgs.get(r.messageId ?? "")?.photoKey : r.messageKind === "dm" ? directMsgs.get(r.messageId ?? "")?.photoKey : null).length,
      photoVerification: canVerifyPhotos && canVerifyReportPhoto(r, actor),
      photoEvidence: Boolean(r.captureKey || r.photoMatch),
      // La captura que adjuntó quien reportó: "ver" si esta persona la puede abrir, "sin permiso" si solo sabe que está
      capture: !r.captureKey ? null : canVerifyPhotos && canViewCapture(r, actor) ? "ver" : "sin permiso",
      urgent: isUrgent(r.reason) || Boolean(message?.hidden && r.status === "open"),
      targetAutoHidden: hidden.has(tid),
      // Varias personas la reportaron por lo mismo: si nadie lo revisa, se suspende sola en esta fecha
      targetAutoSuspendAt: autoSuspend.get(tid)?.at ?? null,
    });
  }
  // Lo más nuevo primero; el panel agrupa, ordena y filtra (y avisa arriba si hay urgentes)
  return c.json(out);
});

/** Historial paginado de la mesa de escritorio. Solo administración general puede atribuir reportes a una cuenta. */
adminRoutes.get("/admin/reports/:id/history", requireAccess("reports", "sanctions"), async (c) => {
  const query = z.object({ direction: z.enum(["received", "sent"]), before: z.string().min(1).max(100).optional() })
    .safeParse(c.req.query());
  if (!query.success) throw new HTTPException(400, { message: "Historial inválido" });
  const { direction, before } = query.data;
  if (direction === "sent" && !isOwner(c.get("user"))) {
    throw new HTTPException(403, { message: "No tenés permiso para ver quién reportó" });
  }
  const [topic] = await db.select({ target: report.targetUserId, group: report.groupId })
    .from(report).where(eq(report.id, c.req.param("id")));
  if (!topic) return c.notFound();
  const subject = direction === "sent"
    ? !topic.group && topic.target && eq(report.reporterId, topic.target)
    : topic.group ? eq(report.groupId, topic.group) : topic.target && eq(report.targetUserId, topic.target);
  if (!subject) return c.json({ items: [], next: null });

  const cursor = alias(report, "history_cursor");
  const cursorRow = before && db.select({ createdAt: cursor.createdAt, id: cursor.id })
    .from(cursor).where(eq(cursor.id, before));
  const rows = await db.select({
    id: report.id,
    reason: report.reason,
    details: report.details,
    status: report.status,
    resolution: report.resolution,
    createdAt: report.createdAt,
    targetName: direction === "sent" ? report.targetName : sql<null>`null`,
  }).from(report).where(and(subject, cursorRow ? sql`(${report.createdAt}, ${report.id}) < (${cursorRow})` : undefined))
    .orderBy(desc(report.createdAt), desc(report.id)).limit(21);
  const items = rows.slice(0, 20);
  c.header("Cache-Control", "no-store");
  return c.json({ items, next: rows.length > items.length ? items.at(-1)?.id ?? null : null });
});

// ---------- Fotos reportadas, pixeladas ----------
// Para decidir hace falta ver de qué foto se trata, pero sin que quien modera se encuentre de golpe con algo fuerte
// (gore, violencia). Cada toque pide el nivel siguiente: el servidor manda la foto cada vez menos pixelada y la
// nítida recién llega en el último paso, así nunca está en el celu antes de que la pidan. Mirarla nítida queda en el
// Registro. Las de reportes por menores no se muestran ni pixeladas: ahí se suspende y se denuncia (MODERACION.md).

/** Bloques de ancho de cada nivel pixelado; el nivel siguiente al último es la foto nítida. */
const PIXEL_LEVELS = [8, 16, 36];
const MAX_REPORT_PHOTOS = 12;
const VIEWED_CLEAR = "Vio sin pixelar una foto de un reporte";

/** Las fotos de un reporte: las que guardó como prueba y, si el mensaje sigue, la suya. */
function reportPhotoKeys(r: typeof report.$inferSelect, messagePhoto?: string | null) {
  if (isMinorReason(r.reason)) return [];
  const keys = r.evidenceKeys.filter((key) => !isGroupAudioKey(key));
  if (messagePhoto && !keys.includes(messagePhoto)) keys.unshift(messagePhoto);
  return keys.slice(0, MAX_REPORT_PHOTOS);
}

/** La foto pixelada según el nivel pedido, o nítida después del último. `clear` dice si se vio nítida. */
async function pixelated(original: Buffer, requested: string | undefined, size: number) {
  const level = Math.min(Math.max(Math.trunc(Number(requested) || 0), 0), PIXEL_LEVELS.length);
  if (level < PIXEL_LEVELS.length) {
    const blocks = PIXEL_LEVELS[level];
    const small = await sharp(original).rotate().resize(blocks, blocks, { fit: "inside" }).toBuffer();
    return { clear: false, bytes: await sharp(small).resize(480, 480, { fit: "inside", kernel: "nearest" }).webp({ quality: 70 }).toBuffer() };
  }
  return { clear: true, bytes: await sharp(original).rotate().resize(size, size, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer() };
}

/** Quien modera no abre la captura de un reporte que hizo, ni de uno sobre su propia cuenta. */
function canViewCapture(r: typeof report.$inferSelect, actorId: string) {
  return Boolean(r.captureKey) && !isMinorReason(r.reason) && r.reporterId !== actorId && r.targetUserId !== actorId;
}

// La captura que adjuntó quien reportó. Puede mostrar quién es, y eso el resto del equipo no lo ve: por eso pide también
// el permiso Verificar fotos.
adminRoutes.get("/admin/reports/:id/capture", requireAccess("reports"), requireAccess("photoVerification"), async (c) => {
  c.header("Cache-Control", "no-store");
  const actor = c.get("user").id;
  const [r] = await db.select().from(report).where(eq(report.id, c.req.param("id")));
  const original = r?.captureKey && canViewCapture(r, actor) ? await readReportCapture(r.captureKey) : null;
  if (!r || !original) throw new HTTPException(404, { message: "Esa captura no está disponible" });
  const { clear, bytes } = await pixelated(Buffer.from(original), c.req.query("nivel"), 2000);
  if (clear) await logAction(actor, "Vio la captura adjunta a un reporte", r.id);
  return c.body(new Uint8Array(bytes), 200, { "Content-Type": "image/webp", "Cache-Control": "no-store" });
});

adminRoutes.get("/admin/reports/:id/photos/:n", requireAccess("reports"), async (c) => {
  c.header("Cache-Control", "no-store");
  const [r] = await db.select().from(report).where(eq(report.id, c.req.param("id")));
  if (!r) throw new HTTPException(404, { message: "Ese reporte ya no está" });
  if (isMinorReason(r.reason)) throw new HTTPException(403, { message: "Las fotos de este reporte no se muestran" });
  const [m] = r.messageId && r.messageKind === "group"
    ? await db.select({ key: groupMessage.photoKey }).from(groupMessage).where(eq(groupMessage.id, r.messageId))
    : r.messageId && r.messageKind === "dm"
      ? await db.select({ key: directMessage.photoKey }).from(directMessage).where(eq(directMessage.id, r.messageId))
      : [];
  const key = reportPhotoKeys(r, m?.key)[Number(c.req.param("n"))];
  const original = key ? await readImage(key) : null;
  if (!original) throw new HTTPException(404, { message: "Esa foto ya no está" });
  const { clear, bytes } = await pixelated(original, c.req.query("nivel"), 1080);
  if (clear) await logAction(c.get("user").id, VIEWED_CLEAR, r.id);
  return c.body(new Uint8Array(bytes), 200, { "Content-Type": "image/webp", "Cache-Control": "no-store" });
});

// Lo que el Registro anota cuando alguien de moderación mira las fotos de un reporte: es sobre moderación, no sobre la cuenta
const NOT_ACCOUNT_HISTORY = ["Consultó las fotos para verificar un reporte", "Vio la captura adjunta a un reporte", "Vio una foto original para verificar un reporte", VIEWED_CLEAR];
// Los permisos del equipo los ve solo la administración general (como en Equipo)
const TEAM_ACTIONS = ["Cambió permisos", "Sacó todos los permisos"];
const HISTORY_LIMIT = 100;

/**
 * El historial de una cuenta, para la mesa de moderación: todos los reportes sobre ella (sin decir quién reportó), lo
 * que hizo moderación (suspensiones, reactivaciones, revisiones, mensajes borrados…), sus pedidos de revisión y cuántos
 * reportes hizo ella y cuántos se descartaron. Quién de moderación hizo cada cosa lo ve solo la administración general,
 * como en el Registro; lo que escribió la persona al pedir la revisión, solo quien tiene el permiso Revisiones.
 */
adminRoutes.get("/admin/users/:id/history", requireAccess("reports", "sanctions"), async (c) => {
  const id = c.req.param("id");
  const access = await accessFor(c.get("user"));
  const owner = access.includes("owner");
  const canAppeals = access.includes("appeals");
  const [p] = await db.select({ createdAt: profile.createdAt, suspendedAt: profile.suspendedAt, suspendReason: profile.suspendReason })
    .from(profile).where(eq(profile.userId, id));
  if (!p) throw new HTTPException(404, { message: "Esa cuenta ya no está" });

  const reports = await db
    .select({ id: report.id, reporterId: report.reporterId, reason: report.reason, details: report.details, status: report.status, resolution: report.resolution, messageKind: report.messageKind, createdAt: report.createdAt, resolvedAt: report.resolvedAt })
    .from(report).where(eq(report.targetUserId, id)).orderBy(desc(report.createdAt)).limit(HISTORY_LIMIT + 1);
  const [reportCount] = await db.select({ n: sql<number>`count(*)::int` }).from(report).where(eq(report.targetUserId, id));
  const made = await db.select({ status: report.status, n: sql<number>`count(*)::int` }).from(report)
    .where(eq(report.reporterId, id)).groupBy(report.status);
  const [mute] = await db.select({ at: reportMute.createdAt }).from(reportMute).where(eq(reportMute.userId, id));

  // Lo que hizo moderación sobre la cuenta o sobre alguno de sus reportes
  const hidden = owner ? NOT_ACCOUNT_HISTORY : [...NOT_ACCOUNT_HISTORY, ...TEAM_ACTIONS];
  const actions = await db.select().from(modAction)
    .where(and(inArray(modAction.targetId, [id, ...reports.map((r) => r.id)]), notInArray(modAction.action, hidden)))
    .orderBy(desc(modAction.createdAt)).limit(HISTORY_LIMIT + 1);
  const actors = owner ? await authorsFor(actions.flatMap((a) => (a.actorId ? [a.actorId] : [])), { realAge: true }) : new Map();
  const appeals = await db.select().from(appeal).where(eq(appeal.userId, id)).orderBy(desc(appeal.createdAt)).limit(20);

  c.header("Cache-Control", "no-store");
  return c.json({
    createdAt: p.createdAt.toISOString(),
    suspendedAt: p.suspendedAt?.toISOString() ?? null,
    suspendReason: p.suspendReason,
    reportCount: reportCount?.n ?? 0,
    reports: reports.slice(0, HISTORY_LIMIT).map((r) => ({
      id: r.id,
      reason: r.reason,
      details: r.details,
      status: r.status,
      resolution: r.resolution,
      messageKind: r.messageKind,
      automatic: !r.reporterId && (r.details ?? "").startsWith(AUTO_DETAILS_PREFIX),
      createdAt: r.createdAt.toISOString(),
      resolvedAt: r.resolvedAt?.toISOString() ?? null,
    })),
    // Los reportes que hizo esta cuenta: muchos descartados pueden ser reportes de mala fe (ver reportSpam.ts)
    reportsMade: {
      total: made.reduce((n, m) => n + m.n, 0),
      dismissed: made.find((m) => m.status === "dismissed")?.n ?? 0,
      mutedAt: mute?.at.toISOString() ?? null,
    },
    actions: actions.slice(0, HISTORY_LIMIT).map((a) => ({
      id: a.id,
      action: a.action,
      details: a.details,
      // Si fue sobre uno de sus reportes (descartarlo, borrar el mensaje…), cuál
      reportId: a.targetId && a.targetId !== id ? a.targetId : null,
      // null: no se dice quién (no es de la administración general)
      actor: !owner ? null : a.actorId ? actors.get(a.actorId)?.name ?? "Cuenta sin perfil" : a.action.startsWith(AUTO_SUSPENDED) ? "La app" : "Cuenta borrada",
      createdAt: a.createdAt.toISOString(),
    })),
    appeals: appeals.map((a) => ({
      id: a.id,
      status: a.status,
      suspendReason: a.suspendReason,
      suspendedAt: a.suspendedAt.toISOString(),
      createdAt: a.createdAt.toISOString(),
      reviewedAt: a.reviewedAt?.toISOString() ?? null,
      body: canAppeals ? a.body : null,
      extra: canAppeals ? a.extra : null,
      response: canAppeals ? a.response : null,
    })),
    more: reports.length > HISTORY_LIMIT || actions.length > HISTORY_LIMIT,
  });
});

async function closeReports(ids: string[], adminId: string, status: "dismissed" | "actioned", resolution: string) {
  if (!ids.length) return;
  await db
    .update(report)
    .set({ status, resolvedBy: adminId, resolvedAt: new Date(), resolution })
    .where(and(inArray(report.id, ids), eq(report.status, "open")));
  // Descartado: la copia del mensaje y los archivos guardados como prueba se liberan
  if (status === "dismissed") await releaseEvidence(ids);
}

// ---------- Alerta de spam de reportes (ver reportSpam.ts y la discusión #219) ----------
// Quién reporta solo lo ve con nombre la administración general (como en los reportes). El resto del equipo con el
// permiso Suspensiones ve la alerta con los números y puede actuar igual.

adminRoutes.get("/admin/report-spam", requireAccess("owner", "sanctions"), async (c) => {
  const owner = (await accessFor(c.get("user"))).includes("owner");
  const [alerts, muted] = await Promise.all([reportSpamAlerts(), mutedReporterList()]);
  const people = owner ? await authorsFor([...alerts, ...muted].map((a) => a.reporterId), { realAge: true }) : new Map();
  // Sin el id de la cuenta: con él se podría ver quién reporta. Se actúa con el identificador de la tarjeta.
  return c.json({
    alerts: alerts.map(({ reporterId, ...a }) => ({ ...a, id: alertKey(reporterId), reporter: owner ? people.get(reporterId) ?? null : null })),
    muted: muted.map(({ reporterId, ...m }) => ({ ...m, id: alertKey(reporterId), reporter: owner ? people.get(reporterId) ?? null : null })),
  });
});

/** La cuenta detrás de una alerta activa (ver resolveAlert). */
async function alertReporter(key: string) {
  const reporterId = await resolveAlert(key);
  if (!reporterId) throw new HTTPException(404, { message: "Esta alerta ya no está activa" });
  return reporterId;
}

/** Descarta en bloque sus reportes de la ventana de la alerta. Los urgentes y los anteriores quedan para revisar de a uno. */
adminRoutes.post("/admin/report-spam/:id/dismiss", requireAccess("owner", "sanctions"), async (c) => {
  const admin = c.get("user");
  const reporterId = await alertReporter(c.req.param("id"));
  const ids = await dismissableReportsBy(reporterId);
  await closeReports(ids, admin.id, "dismissed", "Descartado en bloque: reportes de mala fe");
  await logAction(admin.id, "Descartó en bloque los reportes de una cuenta (reportes de mala fe)", reporterId, `${ids.length} reportes`);
  return c.json({ ok: true, dismissed: ids.length });
});

adminRoutes.post("/admin/report-spam/:id/ignore", requireAccess("owner", "sanctions"), async (c) => {
  const reporterId = await alertReporter(c.req.param("id"));
  await logAction(c.get("user").id, REPORT_SPAM_IGNORED, reporterId);
  return c.json({ ok: true });
});

const suspensionInput = z.object({
  reason: z.string().trim().min(3, "Escribí un motivo").max(300),
  duration: z.object({
    unit: z.enum(SUSPENSION_UNITS),
    amount: z.number().int().min(1),
  }).refine(({ amount, unit }) => amount <= MAX_SUSPENSION_AMOUNT[unit], "Elegí una duración válida").nullish(),
});

adminRoutes.post("/admin/report-spam/:id/suspend", requireAccess("owner", "sanctions"), async (c) => {
  const reporterId = await alertReporter(c.req.param("id"));
  const { reason, duration } = suspensionInput.parse(await c.req.json());
  const suspension = await suspendAccount(c.get("user"), reporterId, reason, duration);
  return c.json({ ok: true, ...suspension });
});

/**
 * Que los reportes de una cuenta dejen de contar: siguen entrando, pero no ocultan, no avisan, no suman y no alcanzan
 * para una suspensión preventiva. Es una decisión de moderación, nunca automática. A la persona no se le avisa.
 */
adminRoutes.post("/admin/report-spam/:id/mute", requireAccess("owner", "sanctions"), async (c) => {
  const admin = c.get("user");
  const target = await alertReporter(c.req.param("id"));
  const { reason } = z.object({ reason: z.string().trim().max(300).optional() }).parse(await c.req.json().catch(() => ({})));
  if (target === admin.id) throw new HTTPException(400, { message: "No podés hacer esto con tu propia cuenta" });
  const added = await db.insert(reportMute).values({ userId: target, mutedBy: admin.id, reason: reason || null })
    .onConflictDoNothing().returning({ id: reportMute.userId });
  if (added.length) await logAction(admin.id, REPORTS_MUTED, target, reason || null);
  return c.json({ ok: true });
});

/** Que vuelvan a contar. El identificador es el de la lista de cuentas cuyos reportes no cuentan. */
adminRoutes.post("/admin/report-spam/:id/unmute", requireAccess("owner", "sanctions"), async (c) => {
  const target = await resolveMuted(c.req.param("id"));
  if (!target) return c.json({ ok: true });
  const gone = await db.delete(reportMute).where(eq(reportMute.userId, target)).returning({ id: reportMute.userId });
  if (gone.length) await logAction(c.get("user").id, REPORTS_UNMUTED, target);
  return c.json({ ok: true });
});

/** Descartar varios reportes de una vez (todos los de una misma persona o grupo). */
adminRoutes.post("/admin/reports/dismiss", requireAccess("reports"), async (c) => {
  const { ids } = z.object({ ids: z.array(z.string().min(1).max(64)).min(1).max(500) }).parse(await c.req.json());
  const open = await db.select({ id: report.id }).from(report).where(and(inArray(report.id, ids), eq(report.status, "open")));
  await closeReports(open.map((r) => r.id), c.get("user").id, "dismissed", "Descartado");
  for (const r of open) await logAction(c.get("user").id, "Descartó un reporte", r.id);
  return c.json({ ok: true, dismissed: open.length });
});

adminRoutes.post("/admin/reports/:id/dismiss", requireAccess("reports"), async (c) => {
  const id = c.req.param("id");
  await closeReports([id], c.get("user").id, "dismissed", "Descartado");
  await logAction(c.get("user").id, "Descartó un reporte", id);
  return c.json({ ok: true });
});

/** Borrar el mensaje reportado. */
adminRoutes.post("/admin/reports/:id/delete-message", requireAccess("reports"), async (c) => {
  const id = c.req.param("id");
  const verification = c.req.header("content-type")?.startsWith("application/json")
    ? z.object({ verified: z.literal(true), reason: z.string().trim().min(3, "Escribí un motivo").max(300) }).parse(await c.req.json())
    : null;
  const actor = c.get("user");
  if (verification && !(await accessFor(actor)).includes("photoVerification")) {
    throw new HTTPException(403, { message: "No tenés permiso para verificar fotos" });
  }
  const [r] = verification ? [await requireVerifiedPhotoAction(id, actor.id)] : await db.select().from(report).where(eq(report.id, id));
  if (verification && r?.status !== "open") throw new HTTPException(409, { message: "Este reporte ya se resolvió" });
  if (!r?.messageId) throw new HTTPException(400, { message: "Este reporte no tiene mensaje" });
  if (r.messageKind === "group") {
    const [m] = await db.update(groupMessage).set({ status: "deleted", body: "", mentions: [] }).where(eq(groupMessage.id, r.messageId)).returning();
    if (m) {
      if (m.photoKey || m.audioKey) {
        await db.update(groupMessage).set({ photoKey: null, audioKey: null, audioSeconds: null }).where(eq(groupMessage.id, m.id));
        if (m.photoKey) await deleteImageUnlessEvidence(m.photoKey);
        if (m.audioKey) await deleteImageUnlessEvidence(m.audioKey);
      }
      await dropPolls([m.id]);
      await emitToGroup(m.groupId, m.userId, "group:deleted", { id: m.id, groupId: m.groupId });
    }
  } else if (r.messageKind === "story") {
    const [s] = await db.delete(story).where(eq(story.id, r.messageId)).returning();
    // La foto queda como prueba mientras el reporte esté abierto o haya terminado en una medida
    if (s) await deleteImageUnlessEvidence(s.key);
  } else {
    const [m] = await db.delete(directMessage).where(eq(directMessage.id, r.messageId)).returning();
    if (m) {
      const [conv] = await db
        .select({ userA: conversation.userA, userB: conversation.userB })
        .from(conversation)
        .where(eq(conversation.id, m.conversationId));
      if (conv) {
        const payload = { conversationId: m.conversationId, id: m.id };
        emitToUser(conv.userA, DM_EVENTS.deleted, payload);
        emitToUser(conv.userB, DM_EVENTS.deleted, payload);
      }
      // La foto queda como prueba del reporte (que termina en una medida); si no, se borra
      if (m.photoKey) await deleteImageUnlessEvidence(m.photoKey);
    }
  }
  // Se cierran todos los reportes abiertos de ese mismo mensaje (varias personas pueden haberlo reportado)
  const same = await db.select({ id: report.id }).from(report)
    .where(and(eq(report.messageId, r.messageId), eq(report.status, "open")));
  const resolution = r.messageKind === "story" ? "Historia borrada" : "Mensaje borrado";
  await closeReports([r.id, ...same.map((x) => x.id)], c.get("user").id, "actioned", resolution);
  await logAction(actor.id, r.messageKind === "story" ? "Borró una historia reportada" : "Borró un mensaje reportado", r.id, verification?.reason);
  return c.json({ ok: true });
});

/**
 * Restaurar un adjunto oculto tras revisar sus reportes como improcedentes. Cierra todos sus reportes abiertos.
 * Si alguno es urgente (menor de edad, contenido íntimo sin consentimiento, amenazas), hace falta el permiso Suspensiones,
 * como en la suspensión preventiva: lo urgente lo revisa alguien con Suspensiones. El registro guarda qué reportes se cerraron.
 */
for (const kind of ["photo", "audio"] as const) {
  adminRoutes.post(`/admin/reports/:id/restore-group-${kind}`, requireAccess("reports"), async (c) => {
    const [r] = await db.select().from(report).where(eq(report.id, c.req.param("id")));
    if (!r?.messageId || r.messageKind !== "group") return c.notFound();
    const actor = c.get("user");
    const sanctions = (await accessFor(actor)).includes("sanctions");
    const result = await db.transaction(async (tx) => {
      const [m] = await tx.select().from(groupMessage).where(eq(groupMessage.id, r.messageId!)).for("update");
      const hidden = kind === "audio" ? m?.audioKey && m.audioHiddenAt : m?.photoKey && m.photoHiddenAt;
      if (!m || !hidden || m.status !== "published") return null;
      const open = and(eq(report.messageId, m.id), eq(report.messageKind, "group"), eq(report.status, "open"));
      const pending = await tx.select({ id: report.id, reason: report.reason }).from(report).where(open).for("update");
      if (!sanctions && pending.some((x) => isUrgent(x.reason))) {
        throw new HTTPException(403, { message: "Hay un reporte urgente. Solo alguien con el permiso Suspensiones puede restaurar el adjunto." });
      }
      const closed = await tx.update(report).set({ status: "dismissed", resolvedBy: actor.id, resolvedAt: new Date(), resolution: kind === "audio" ? "Nota de voz restaurada" : "Foto restaurada" })
        .where(and(open, inArray(report.id, pending.map((x) => x.id))))
        .returning({ id: report.id, reason: report.reason });
      await tx.update(groupMessage).set(kind === "audio" ? { audioHiddenAt: null } : { photoHiddenAt: null }).where(eq(groupMessage.id, m.id));
      return { m, closed };
    });
    if (!result) return c.notFound();
    await releaseEvidence(result.closed.map(({ id }) => id));
    const detail = result.closed.length
      ? "Reportes cerrados: " + result.closed.map((x) => `${x.id} (${x.reason})`).join(", ")
      : "Sin reportes abiertos";
    await logAction(actor.id, kind === "audio" ? "Restauró una nota de voz" : "Restauró una foto de grupo", result.m.id, detail);
    emitToGroupRoom(result.m.groupId, `group:${kind}-visibility`, { id: result.m.id, groupId: result.m.groupId, hidden: false });
    return c.json({ ok: true });
  });
}

adminRoutes.get("/admin/reports/:id/audio-evidence", requireAccess("reports"), async (c) => {
  c.header("Cache-Control", "no-store");
  const id = c.req.param("id");
  async function evidenceKey() {
    const [r] = await db.select().from(report).where(and(
      eq(report.id, id), eq(report.messageKind, "group"), inArray(report.status, ["open", "actioned"]),
    ));
    // El primero es el reportado: lo que se suma al suspender va después
    return r && isAudioReport(r) ? r.evidenceKeys.find(isGroupAudioKey) : undefined;
  }
  const key = await evidenceKey();
  if (!key) return c.notFound();
  const source = await groupAudioFile(key);
  if (!source || await evidenceKey() !== key) return c.notFound();
  return serveRangedMedia(c.req.header("range"), source, "audio/mp4");
});

// Suspensión preventiva: quien tiene solo el permiso Reportes puede suspender ante un reporte abierto por menor de edad,
// para no dejar la cuenta activa hasta que aparezca alguien con Suspensiones. Después otra persona la confirma o la levanta.
// Ante cualquier otro reporte abierto, puede hacer una suspensión corta: vence sola y no borra contenido (ver suspendAccount).
// Se marca en el registro (sin migración): está pendiente si la última de estas acciones sobre la cuenta es la preventiva.
type StaffUser = Parameters<typeof accessFor>[0] & { id: string };
const SUSPENDED = "Suspendió una cuenta";
const PREVENTIVE = "Suspendió una cuenta de forma preventiva (menor de edad)";
const CONFIRMED = "Confirmó una suspensión preventiva";
const KEPT_ON_APPEAL = "Mantuvo una suspensión al revisarla";
const ACCOUNT_DELETED_ON_REQUEST = "Borró una cuenta por pedido de supresión (Ley 25.326)";

/**
 * De estas cuentas suspendidas, cuáles tienen una suspensión que nadie revisó todavía: la preventiva (menor de edad)
 * o la automática (reportes de varias personas, ver autoSuspend.ts). Devuelve cuál de las dos.
 */
async function pendingReview(ids: string[]): Promise<Map<string, "preventive" | "automatic">> {
  if (!ids.length) return new Map();
  const rows = await db.select({ targetId: modAction.targetId, action: modAction.action }).from(modAction)
    .where(and(inArray(modAction.targetId, ids), inArray(modAction.action, [SUSPENDED, PREVENTIVE, AUTO_SUSPENDED, CONFIRMED, KEPT_ON_APPEAL])))
    .orderBy(desc(modAction.createdAt));
  const last = new Map<string, string>();
  for (const r of rows) if (r.targetId && !last.has(r.targetId)) last.set(r.targetId, r.action);
  const out = new Map<string, "preventive" | "automatic">();
  for (const id of ids) {
    if (last.get(id) === PREVENTIVE) out.set(id, "preventive");
    else if (last.get(id) === AUTO_SUSPENDED) out.set(id, "automatic");
  }
  return out;
}

/** Suspender una cuenta cierra sus sesiones y sus reportes abiertos. */
adminRoutes.post("/admin/users/:id/suspend", requireAccess("sanctions", "reports"), async (c) => {
  const { reason, duration, photoReportId } = suspensionInput.extend({
    // Desde una foto verificada con la marca invisible (ver reportPhotos.ts)
    photoReportId: z.string().max(200).optional(),
  }).parse(await c.req.json());
  const suspension = await suspendAccount(c.get("user"), c.req.param("id"), reason, duration, photoReportId);
  return c.json({ ok: true, ...suspension });
});

/** Suspende una cuenta: desde un reporte, o desde una alerta de spam de reportes (ver /admin/report-spam). */
async function suspendAccount(admin: StaffUser, target: string, reason: string, duration?: SuspensionDuration | null, photoReportId?: string) {
  if (target === admin.id) throw new HTTPException(400, { message: "No podés suspenderte a vos" });
  const mine = await accessFor(admin);
  // Con el permiso Reportes: sin plazo es la preventiva; con plazo, una suspensión corta
  const full = mine.includes("sanctions");
  const preventive = !full && !duration;
  if (!full && duration && !isShortSuspension(duration)) {
    throw new HTTPException(403, { message: `Con el permiso Reportes podés suspender hasta ${SHORT_SUSPENSION_DAYS} días. Si hace falta más, dejá el reporte abierto para alguien con el permiso Suspensiones` });
  }
  if (preventive) {
    const [minor] = await db.select({ id: report.id }).from(report)
      .where(and(eq(report.targetUserId, target), eq(report.status, "open"), inArray(report.reason, [...MINOR_REASONS]))).limit(1);
    if (!minor) throw new HTTPException(403, { message: "Con el permiso Reportes, sin plazo solo podés suspender ante un reporte abierto que involucre a menores" });
    // Los reportes por menor de edad cuentan siempre, aunque vengan de cuentas cuyos reportes no cuentan (reportSpam.ts)
  }
  // Con un plazo, la cuenta volvería sola y su reporte quedaría cerrado: ante un posible menor, no.
  if (duration) {
    const [minor] = await db.select({ id: report.id }).from(report)
      .where(and(eq(report.targetUserId, target), eq(report.status, "open"), inArray(report.reason, [...MINOR_REASONS]))).limit(1);
    if (minor) {
      throw new HTTPException(400, { message: "Tiene un reporte abierto que involucra a menores: suspendela sin plazo o, si no corresponde, descartá antes ese reporte" });
    }
  }
  // La corta necesita un reporte abierto que cuente (ver reportSpam.ts) y que no haya mandado la misma persona que modera:
  // nadie reporta y suspende por su cuenta. Como al suspender se cierran los reportes, para repetirla hace falta uno nuevo.
  if (!full && duration) {
    const [other] = await db.select({ id: report.id }).from(report)
      .where(and(eq(report.targetUserId, target), eq(report.status, "open"), reportCounts,
        or(isNull(report.reporterId), ne(report.reporterId, admin.id)))).limit(1);
    if (!other) throw new HTTPException(403, { message: "Con el permiso Reportes solo podés suspender ante un reporte abierto que haya mandado otra persona" });
  }
  // Que una cuenta de moderación (o una robada) no pueda dejar afuera del panel a quien administra.
  const [t] = await db.select({ id: user.id, email: user.email, emailVerified: user.emailVerified }).from(user).where(eq(user.id, target));
  if (!t) throw new HTTPException(404, { message: "Esa cuenta no existe" });
  if (isOwner(t)) throw new HTTPException(403, { message: "No se puede suspender a la administración general" });
  if (moderates(await accessFor(t)) && !mine.includes("owner")) {
    throw new HTTPException(403, { message: "Solo la administración general puede suspender a alguien del equipo de moderación" });
  }
  if (photoReportId) {
    if (!full || !mine.includes("reports") || !mine.includes("photoVerification")) {
      throw new HTTPException(403, { message: "No tenés permiso para aplicar esta medida" });
    }
    const r = await requireVerifiedPhotoAction(photoReportId, admin.id, target);
    if (r.status !== "open") throw new HTTPException(409, { message: "Este reporte ya se resolvió" });
  }
  const suspendedAt = new Date();
  const suspendedUntil = duration ? suspensionEnd(suspendedAt, duration) : null;
  const [p] = await db.update(profile).set({ suspendedAt, suspendedUntil, suspendReason: reason, suspendedBy: admin.id })
    .where(and(eq(profile.userId, target), sql`not ${activeSuspension()}`)).returning({ id: profile.userId });
  if (!p) {
    const [existing] = await db.select({ id: profile.userId }).from(profile).where(eq(profile.userId, target));
    if (!existing) throw new HTTPException(404, { message: "Esa cuenta no existe" });
    throw new HTTPException(409, { message: "Esa cuenta ya está suspendida" });
  }
  // Sin plazo (permanente o preventiva): que no se pueda registrar de nuevo con ese mail ni, por unos días, desde sus IP.
  // Antes de cerrar las sesiones, que tienen las IP. Nunca frena la suspensión (ver signupBlock.ts).
  if (!suspendedUntil) await blockSignups(target, suspendedAt, { ip: "now" });
  await db.delete(session).where(eq(session.userId, target));
  forgetSessions(target);
  disconnectUser(target);
  // Primero la prueba: los reportes guardan los archivos que necesitan antes de que se borren (ver suspension.ts)
  await keepEvidence(target);
  const open = await db.select({ id: report.id }).from(report)
    .where(and(eq(report.targetUserId, target), eq(report.status, "open")));
  const hours = suspendedUntil ? formatSuspensionHours(suspendedUntil.getTime() - suspendedAt.getTime()) : null;
  const term = hours ? ` por ${hours}` : "";
  await closeReports(open.map((r) => r.id), admin.id, "actioned", `Cuenta suspendida${term}: ${reason}`);
  // Una suspensión temporal conserva el contenido para que la cuenta pueda volver al vencer.
  const reportReference = photoReportId ? ` · Reporte ${photoReportId}` : "";
  const result = suspendedUntil
    ? `Duración: ${hours} · Vence el ${suspendedUntil.toISOString()}`
    : await purgeSuspendedContent(target).then(({ groupMessages, files }) =>
      `Se borraron ${groupMessages} mensajes en grupos y ${files} archivos`);
  await logAction(admin.id, preventive ? PREVENTIVE : SUSPENDED, target, `${reason}${reportReference} · ${result}`);
  if (preventive) {
    await notifyStaff(
      "sanctions",
      { title: "Suspensión para revisar", body: "Hay una suspensión preventiva esperando que alguien la revise.", url: "/admin", tag: "suspension-preventiva" },
      { ownersAlways: true },
    );
  }
  // Aviso por mail (sin el motivo: se lee en la app, donde también se pide la revisión)
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, target));
  if (u) void sendMail(suspendedMail(u.email, suspendedAt, suspendedUntil), "account");
  return { suspendedAt: suspendedAt.toISOString(), suspendedUntil: suspendedUntil?.toISOString() ?? null };
}

/** Reactivar una cuenta. Si tenía un pedido de revisión abierto, queda resuelto a su favor. */
adminRoutes.post("/admin/users/:id/unsuspend", requireAccess("sanctions"), async (c) => {
  const admin = c.get("user");
  const target = c.req.param("id");
  await db.update(profile).set({ suspendedAt: null, suspendedUntil: null, suspendReason: null, suspendedBy: null }).where(eq(profile.userId, target));
  await releaseSignupBlocks(target);
  await db.update(appeal)
    .set({ status: "lifted", response: "Reactivamos tu cuenta.", reviewedBy: admin.id, reviewedAt: new Date() })
    .where(and(eq(appeal.userId, target), eq(appeal.status, "open")));
  await logAction(admin.id, "Reactivó una cuenta", target);
  return c.json({ ok: true });
});

/**
 * Pedido de supresión (Ley 25.326, art. 16): la administración general borra una cuenta con el mismo código que
 * "Borrar mi cuenta". Antes hay que verificar que el pedido llegó desde el mail de la cuenta. Si tiene reportes
 * urgentes abiertos, primero se resuelven: puede hacer falta conservar datos (art. 16 inc. 5).
 */
adminRoutes.post("/admin/users/:id/delete", requireAccess("owner"), async (c) => {
  const admin = c.get("user");
  const target = c.req.param("id");
  const body = z.object({ confirm: z.literal("borrar") }).safeParse(await c.req.json().catch(() => ({})));
  if (!body.success) throw new HTTPException(400, { message: "Falta confirmar el borrado" });
  const [t] = await db.select({ id: user.id, email: user.email, emailVerified: user.emailVerified }).from(user).where(eq(user.id, target));
  if (!t) throw new HTTPException(404, { message: "Esa cuenta no existe" });
  if (t.id === admin.id || isOwner(t)) throw new HTTPException(403, { message: "No se puede borrar desde acá una cuenta de la administración general" });
  const [urgent] = await db.select({ id: report.id }).from(report)
    .where(and(eq(report.targetUserId, target), eq(report.status, "open"), inArray(report.reason, [...URGENT_REASONS]))).limit(1);
  if (urgent) throw new HTTPException(409, { message: "Tiene reportes urgentes abiertos: resolvelos antes de borrar la cuenta" });
  await deleteAccount(target);
  await logAction(admin.id, ACCOUNT_DELETED_ON_REQUEST, target);
  return c.json({ ok: true });
});

/** Mantener una suspensión que falta revisar (ver pendingReview). La tiene que revisar alguien que no la hizo ni reportó a la cuenta. */
adminRoutes.post("/admin/users/:id/confirm-suspension", requireAccess("sanctions"), async (c) => {
  const me = c.get("user");
  const target = c.req.param("id");
  const [p] = await db.select({ by: profile.suspendedBy, at: profile.suspendedAt }).from(profile).where(and(eq(profile.userId, target), activeSuspension()));
  const kind = p?.at ? (await pendingReview([target])).get(target) : undefined;
  if (!kind) throw new HTTPException(409, { message: "No hay una suspensión para revisar" });
  if (p.by === me.id) throw new HTTPException(403, { message: "Esta suspensión la hiciste vos: la tiene que revisar otra persona del equipo" });
  if ((await reportedBy(me, [target])).has(target)) {
    throw new HTTPException(403, { message: "A esta cuenta la reportaste vos: la tiene que revisar otra persona del equipo" });
  }
  // La automática no borró lo público (podía ser un ataque): se borra ahora que una persona la mantiene
  const purged = kind === "automatic" ? await purgeSuspendedContent(target) : null;
  // Y sus IP empiezan a contar para el bloqueo de registro (ver signupBlock.ts)
  if (kind === "automatic") await confirmSignupBlocks(target);
  await logAction(me.id, CONFIRMED, target,
    purged ? `Se borraron ${purged.groupMessages} mensajes en grupos y ${purged.files} archivos` : null);
  return c.json({ ok: true });
});

adminRoutes.get("/admin/suspended", requireAccess("sanctions", "appeals"), async (c) => {
  const me = c.get("user");
  const rows = await db
    .select({ id: profile.userId, reason: profile.suspendReason, at: profile.suspendedAt, until: profile.suspendedUntil, by: profile.suspendedBy })
    .from(profile)
    .where(activeSuspension())
    .orderBy(desc(profile.suspendedAt));
  const people = await authorsFor(rows.map((r) => r.id), { realAge: true });
  const pending = await pendingReview(rows.map((r) => r.id));
  const reportedByMe = await reportedBy(me, [...pending.keys()]);
  return c.json(rows.map((r) => ({
    ...people.get(r.id)!,
    reason: r.reason,
    suspendedAt: r.at!.toISOString(),
    suspendedUntil: r.until?.toISOString() ?? null,
    preventive: pending.get(r.id) === "preventive",
    automatic: pending.get(r.id) === "automatic",
    suspendedByMe: r.by === me.id,
    // Si falta revisarla y la reportaste vos, la mantiene otra persona
    reportedByMe: reportedByMe.has(r.id),
  })));
});

// ---------- Pedidos de revisión de suspensiones ----------

/**
 * De estas cuentas, a cuáles reportó quien mira: mantener la suspensión o resolver su revisión le toca a otra persona.
 * Cuentan los reportes que terminaron en una medida, los que siguen abiertos (una suspensión automática no los cierra) y
 * los propios que descartó quien mira. Solo se le dice a quien reportó. A la administración general no la frena.
 */
async function reportedBy(me: StaffUser, ids: string[]): Promise<Set<string>> {
  if (!ids.length || (await accessFor(me)).includes("owner")) return new Set();
  const rows = await db.selectDistinct({ id: report.targetUserId }).from(report)
    .where(and(inArray(report.targetUserId, ids), eq(report.reporterId, me.id),
      or(inArray(report.status, ["open", "actioned"]), eq(report.resolvedBy, me.id))));
  return new Set(rows.flatMap((r) => r.id ?? []));
}

/** Pedidos de revisión, con el contexto mínimo: el motivo y los reportes que terminaron en la suspensión. */
adminRoutes.get("/admin/appeals", requireAccess("appeals"), async (c) => {
  const me = c.get("user");
  const closed = c.req.query("status") === "closed";
  const rows = await db.select().from(appeal)
    .where(closed ? inArray(appeal.status, ["upheld", "lifted"]) : eq(appeal.status, "open"))
    .orderBy(closed ? desc(appeal.reviewedAt) : appeal.createdAt)
    .limit(100);
  const people = await authorsFor(rows.map((a) => a.userId), { realAge: true });
  const profiles = rows.length ? await db.select({
    id: profile.userId, at: profile.suspendedAt, until: profile.suspendedUntil,
  }).from(profile).where(inArray(profile.userId, rows.map((row) => row.userId))) : [];
  const suspensions = new Map(profiles.map((row) => [row.id, row]));
  const reportedByMe = await reportedBy(me, rows.map((a) => a.userId));
  const othersCanReview = (await staffIdsWith("appeals")).some((id) => id !== me.id);
  const out = [];
  for (const a of rows) {
    // Los reportes que se cerraron con esta suspensión. Sin quién reportó.
    const reps = await db.select({ reason: report.reason, details: report.details, messageBody: report.messageBody, createdAt: report.createdAt })
      .from(report)
      .where(and(eq(report.targetUserId, a.userId), eq(report.status, "actioned")))
      .orderBy(desc(report.createdAt))
      .limit(10);
    const suspension = suspensions.get(a.userId);
    const matches = suspension?.at?.getTime() === a.suspendedAt.getTime();
    out.push({
      id: a.id,
      person: people.get(a.userId) ?? { id: a.userId, name: "Cuenta sin perfil", age: 0, photo: null },
      suspendReason: a.suspendReason,
      suspendedAt: a.suspendedAt.toISOString(),
      suspendedUntil: matches ? suspension?.until?.toISOString() ?? null : null,
      suspensionMatches: matches,
      // Si la suspendiste vos y hay otra persona con el permiso Revisiones, la tiene que revisar ella
      suspendedByMe: a.suspendedBy === me.id,
      // Lo mismo si la reportaste vos
      reportedByMe: reportedByMe.has(a.userId),
      othersCanReview,
      body: a.body,
      extra: a.extra,
      status: a.status,
      response: a.response,
      createdAt: a.createdAt.toISOString(),
      reviewedAt: a.reviewedAt?.toISOString() ?? null,
      reports: reps.map((r) => ({ reason: r.reason, details: r.details, message: r.messageBody, createdAt: r.createdAt.toISOString() })),
    });
  }
  return c.json(out);
});

/** Resolver un pedido: mantener la suspensión o levantarla, siempre con una respuesta que la persona lee. */
adminRoutes.post("/admin/appeals/:id/resolve", requireAccess("appeals"), async (c) => {
  const me = c.get("user");
  const { decision, response } = z.object({
    decision: z.enum(["uphold", "lift"]),
    response: z.string().trim().min(10, "Escribí una respuesta para la persona").max(1000),
  }).parse(await c.req.json());
  const [a] = await db.select().from(appeal).where(eq(appeal.id, c.req.param("id")));
  if (!a) throw new HTTPException(404, { message: "Ese pedido no existe" });
  if (a.status !== "open") throw new HTTPException(409, { message: "Ese pedido ya se resolvió" });
  if (a.suspendedBy === me.id && (await staffIdsWith("appeals")).some((id) => id !== me.id)) {
    throw new HTTPException(403, { message: "Esta suspensión la hiciste vos: la tiene que revisar otra persona del equipo" });
  }
  if ((await reportedBy(me, [a.userId])).has(a.userId) && (await staffIdsWith("appeals")).some((id) => id !== me.id)) {
    throw new HTTPException(403, { message: "A esta cuenta la reportaste vos: la tiene que revisar otra persona del equipo" });
  }
  await db.update(appeal)
    .set({ status: decision === "lift" ? "lifted" : "upheld", response, reviewedBy: me.id, reviewedAt: new Date() })
    .where(eq(appeal.id, a.id));
  // Si era una suspensión automática sin revisar, mantenerla también borra lo público (ver confirm-suspension)
  if (decision === "uphold") {
    const [same] = await db.select({ id: profile.userId }).from(profile)
      .where(and(eq(profile.userId, a.userId), eq(profile.suspendedAt, a.suspendedAt), activeSuspension()));
    if (same && (await pendingReview([a.userId])).get(a.userId) === "automatic") {
      await purgeSuspendedContent(a.userId);
      await confirmSignupBlocks(a.userId);
    }
  }
  if (decision === "lift") {
    // Solo si sigue siendo la misma suspensión
    const [lifted] = await db.update(profile).set({ suspendedAt: null, suspendedUntil: null, suspendReason: null, suspendedBy: null })
      .where(and(eq(profile.userId, a.userId), eq(profile.suspendedAt, a.suspendedAt))).returning({ id: profile.userId });
    if (lifted) await releaseSignupBlocks(a.userId);
  }
  const same = a.suspendedBy === me.id ? " (la revisó la misma persona que suspendió)" : "";
  await logAction(me.id, decision === "lift" ? "Levantó una suspensión al revisarla" : "Mantuvo una suspensión al revisarla", a.userId, response + same);
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, a.userId));
  if (u) void sendMail(appealReviewedMail(u.email, decision === "lift"), "account");
  return c.json({ ok: true });
});

// ---------- Grupos (solo administración general) ----------

/** Dar de baja un grupo: desaparece para todo el mundo y queda guardado como prueba. Cierra sus reportes abiertos. */
adminRoutes.post("/admin/groups/:id/remove", requireAccess("owner"), async (c) => {
  const admin = c.get("user");
  const { reason } = z.object({ reason: z.string().trim().min(3, "Escribí un motivo").max(300) }).parse(await c.req.json());
  const [g] = await db.select().from(group).where(eq(group.id, c.req.param("id")));
  if (!g) throw new HTTPException(404, { message: "Ese grupo no existe" });
  if (g.isGeneral) throw new HTTPException(400, { message: "El chat general no se puede dar de baja" });
  if (g.removedAt) throw new HTTPException(409, { message: "Ese grupo ya está dado de baja" });
  await removeGroup(g.id, `Moderación: ${reason}`);
  const open = await db.select({ id: report.id }).from(report).where(and(eq(report.groupId, g.id), eq(report.status, "open")));
  await closeReports(open.map((r) => r.id), admin.id, "actioned", `Grupo dado de baja: ${reason}`);
  await logAction(admin.id, "Dio de baja un grupo", g.id, reason);
  return c.json({ ok: true });
});

/**
 * Ritmo del chat general: cuántos mensajes por persona cada 2 minutos. El resto de las reglas queda igual, salvo la
 * rotación: se corre para que duplicar la espera no empiece antes de llegar a lo que se permite. Lo que ya está en
 * cola sale a la hora que tenía.
 */
adminRoutes.put("/admin/general/pace", requireAccess("owner"), async (c) => {
  const r = z.object({ messages: z.literal(GENERAL_PACES) }).safeParse(await c.req.json().catch(() => null));
  if (!r.success) throw new HTTPException(400, { message: `Elegí entre ${GENERAL_PACES[0]} y ${GENERAL_PACES.at(-1)} mensajes` });
  const { messages } = r.data;
  const [g] = await db.select().from(group).where(eq(group.isGeneral, true));
  if (!g) throw new HTTPException(404, { message: "Ese grupo no existe" });
  const rules = {
    ...g.spamRules,
    burst: messages,
    intervalSeconds: GENERAL_PACE_SECONDS / messages,
    rotationMax: Math.max(DEFAULT_SPAM_RULES.rotationMax, messages + 1),
  };
  await db.update(group).set({ spamRules: rules }).where(eq(group.id, g.id));
  await logAction(c.get("user").id, "Cambió el ritmo del chat general", g.id, `${messages} cada 2 minutos`);
  emitToGroupRoom(g.id, "group:rules", { groupId: g.id, rules });
  return c.json({ rules });
});

/** Volver a activar un grupo dado de baja (si fue un error). Los miembros siguen siendo los mismos. */
adminRoutes.post("/admin/groups/:id/restore", requireAccess("owner"), async (c) => {
  const [g] = await db.update(group).set({ removedAt: null, removedReason: null })
    .where(and(eq(group.id, c.req.param("id")), isNotNull(group.removedAt))).returning();
  if (!g) throw new HTTPException(404, { message: "Ese grupo no está dado de baja" });
  await logAction(c.get("user").id, "Volvió a activar un grupo", g.id);
  return c.json({ ok: true });
});

/** Grupos dados de baja, con cuántos días les quedan antes de borrarse del todo. */
adminRoutes.get("/admin/groups/removed", requireAccess("owner"), async (c) => {
  const rows = await db.select().from(group).where(isNotNull(group.removedAt)).orderBy(desc(group.removedAt));
  return c.json(rows.map((g) => ({
    id: g.id,
    name: g.name,
    description: g.description,
    removedAt: g.removedAt!.toISOString(),
    reason: g.removedReason,
    purgeAt: new Date(g.removedAt!.getTime() + REMOVED_GROUP_DAYS * 86_400_000).toISOString(),
  })));
});

// Se usa POST para que los mails y códigos queden fuera de la URL (y de los registros del servidor).
const accountName = sql<string>`coalesce(${profile.displayName}, ${user.name})`;
/** El código de ocho caracteres de la marca visible: el comienzo del ID de la cuenta. */
const SHORT_CODE = /^[a-zA-Z0-9_-]{8}$/;

adminRoutes.post("/admin/accounts/search", requireAccess("sanctions"), async (c) => {
  const query = z.object({ query: z.string().trim().regex(/^[a-zA-Z0-9_-]{8,64}$/) }).parse(await c.req.json()).query;
  const fields = { id: user.id, name: accountName, suspendedAt: profile.suspendedAt, suspendedUntil: profile.suspendedUntil };
  // Una cadena de ocho caracteres puede ser también el ID completo de otra cuenta.
  const matches = await db.select(fields).from(user).innerJoin(profile, eq(profile.userId, user.id))
    .where(query.length === 8 ? sql`left(${user.id}, 8) = ${query}` : eq(user.id, query)).limit(2);
  const found = matches.length === 1 ? matches[0] : null;
  const account = found && {
    id: found.id, name: found.name, suspendedAt: isSuspended(found) ? found.suspendedAt : null,
    ...(isSuspended(found) && found.suspendedUntil ? { suspendedUntil: found.suspendedUntil } : {}),
  };
  c.header("Cache-Control", "no-store");
  return c.json({ account, ambiguous: matches.length > 1 });
});

// ---------- Equipo y registro (solo administración general) ----------

/** Quiénes tienen permisos chicos. */
adminRoutes.get("/admin/team", requireAccess("owner"), async (c) => {
  const rows = await db.select().from(staffPermission).orderBy(staffPermission.createdAt);
  const people = await authorsFor(rows.map((r) => r.userId), { realAge: true });
  const byUser = new Map<string, { permissions: string[]; since: string }>();
  for (const r of rows) {
    const x = byUser.get(r.userId) ?? { permissions: [], since: r.createdAt.toISOString() };
    x.permissions.push(r.permission);
    byUser.set(r.userId, x);
  }
  return c.json([...byUser].map(([id, x]) => ({ ...(people.get(id) ?? { id, name: "Cuenta sin perfil", age: 0, photo: null }), ...x })));
});

/** Los permisos de una persona, para darlos o sacarlos desde su perfil. */
adminRoutes.get("/admin/team/:userId", requireAccess("owner"), async (c) => {
  const [u] = await db.select({ id: user.id, email: user.email, emailVerified: user.emailVerified }).from(user)
    .where(eq(user.id, c.req.param("userId")));
  if (!u) throw new HTTPException(404, { message: "No encontramos esa cuenta" });
  if (isOwner(u)) return c.json({ owner: true, permissions: [...GRANTABLE_PERMISSIONS] });
  const rows = await db.select({ p: staffPermission.permission }).from(staffPermission).where(eq(staffPermission.userId, u.id));
  return c.json({ owner: false, permissions: rows.map((r) => r.p) });
});

/** Dar o cambiar permisos. La cuenta se busca por su ID o por su mail. Una lista vacía saca todos. */
adminRoutes.post("/admin/team", requireAccess("owner"), async (c) => {
  const me = c.get("user");
  const { account, permissions } = z.object({
    account: z.string().trim().min(3).max(200),
    permissions: z.array(z.enum(GRANTABLE_PERMISSIONS)).max(GRANTABLE_PERMISSIONS.length),
  }).parse(await c.req.json());
  const [u] = await db.select({ id: user.id, email: user.email, emailVerified: user.emailVerified }).from(user)
    .where(account.includes("@") ? sql`lower(${user.email}) = ${account.toLowerCase()}` : eq(user.id, account));
  if (!u) throw new HTTPException(404, { message: "No encontramos esa cuenta" });
  if (u.id === me.id) throw new HTTPException(400, { message: "Ya tenés todos los permisos" });
  if (isOwner(u)) throw new HTTPException(400, { message: "Esa cuenta ya tiene administración general" });
  const perms = [...new Set(permissions)];
  if (perms.includes("photoVerification") && !perms.includes("reports")) {
    throw new HTTPException(400, { message: "Verificar fotos también requiere el permiso Reportes" });
  }
  await grant(u.id, perms, me.id);
  const names: Record<string, string> = { reports: "Reportes", sanctions: "Suspensiones", appeals: "Revisiones", photoVerification: "Verificar fotos", suggestions: "Sugerencias", metrics: "Números", dev: "Devs" };
  await logAction(me.id, perms.length ? "Cambió permisos" : "Sacó todos los permisos", u.id, perms.map((p) => names[p]).join(", ") || null);
  return c.json({ ok: true });
});

/**
 * Personas: buscar cuentas por nombre (o por ID, código de la marca visible o mail exacto) y ver de un vistazo si tienen administración general,
 * permisos, una suspensión o si están ocultas por reportes urgentes. Solo para la administración general.
 * Sin búsqueda, cada filtro muestra su lista: equipo, suspendidas, ocultas o las cuentas más nuevas.
 */
adminRoutes.post("/admin/people", requireAccess("owner"), async (c) => {
  const { q, filter } = z.object({
    q: z.string().trim().max(100).default(""),
    filter: z.enum(["all", "staff", "suspended", "hidden"]).default("all"),
  }).parse(await c.req.json().catch(() => ({})));
  const LIMIT = 40;
  const [owners, staffRows, hidden] = await Promise.all([
    ownerIds(),
    db.select({ id: staffPermission.userId, p: staffPermission.permission }).from(staffPermission),
    autoHiddenUsers(),
  ]);
  const perms = new Map<string, string[]>();
  for (const r of staffRows) perms.set(r.id, [...(perms.get(r.id) ?? []), r.p]);

  const conds = [];
  if (q) {
    const like = `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
    conds.push(or(
      sql`${profile.displayName} ilike ${like}`, eq(user.id, q), sql`lower(${user.email}) = ${q.toLowerCase()}`,
      ...(SHORT_CODE.test(q) ? [sql`left(${user.id}, 8) = ${q}`] : []),
    )!);
  }
  if (filter === "staff") conds.push(inArray(user.id, [...new Set([...owners, ...perms.keys()])].concat("")));
  if (filter === "suspended") conds.push(activeSuspension());
  if (filter === "hidden") conds.push(inArray(user.id, [...hidden].concat("")));
  const rows = await db
    .select({ id: user.id, createdAt: user.createdAt, suspendedAt: profile.suspendedAt, suspendedUntil: profile.suspendedUntil, suspendReason: profile.suspendReason })
    .from(user).innerJoin(profile, eq(profile.userId, user.id))
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(user.createdAt)).limit(LIMIT + 1);
  const page = rows.slice(0, LIMIT);
  const ids = page.map((r) => r.id);
  const [people, open] = await Promise.all([
    authorsFor(ids, { realAge: true }),
    ids.length
      ? db.select({ id: report.targetUserId, n: sql<number>`count(*)::int` }).from(report)
        .where(and(inArray(report.targetUserId, ids), eq(report.status, "open"))).groupBy(report.targetUserId)
      : Promise.resolve([]),
  ]);
  const openBy = new Map(open.map((r) => [r.id, r.n]));
  c.header("Cache-Control", "no-store");
  return c.json({
    people: page.flatMap((r) => {
      const a = people.get(r.id);
      const suspended = isSuspended(r);
      return a ? [{
        ...a,
        joinedAt: r.createdAt.toISOString(),
        owner: owners.includes(r.id),
        permissions: perms.get(r.id) ?? [],
        suspendedAt: suspended ? r.suspendedAt!.toISOString() : null,
        suspendedUntil: suspended ? r.suspendedUntil?.toISOString() ?? null : null,
        suspendReason: suspended ? r.suspendReason : null,
        hidden: hidden.has(r.id),
        openReports: openBy.get(r.id) ?? 0,
      }] : [];
    }),
    more: rows.length > LIMIT,
  });
});

/** Lo último que hizo moderación. */
adminRoutes.get("/admin/log", requireAccess("owner"), async (c) => {
  const rows = await db.select().from(modAction).orderBy(desc(modAction.createdAt)).limit(200);
  const people = await authorsFor(rows.flatMap((r) => (r.actorId ? [r.actorId] : [])), { realAge: true });
  return c.json(rows.map((r) => ({
    id: r.id,
    actor: r.actorId ? people.get(r.actorId)?.name ?? "Cuenta sin perfil" : r.action.startsWith(AUTO_SUSPENDED) ? "La app" : "Cuenta borrada",
    action: r.action,
    targetId: r.targetId,
    details: r.details,
    createdAt: r.createdAt.toISOString(),
  })));
});
