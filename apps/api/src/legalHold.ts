// Conservar datos por un posible delito, aunque la persona borre su cuenta.
//
// La Ley 25.326 da derecho a que se borren los datos, salvo que eso perjudique derechos o intereses legítimos de otra
// persona (art. 16 inc. 5), y manda destruirlos cuando ya no hacen falta (art. 4 inc. 7). Por eso acá no se guarda nada
// "por las dudas": hace falta un indicio concreto, se guarda lo mínimo y tiene fecha de vencimiento.
//
// - Indicio: un reporte urgente (URGENT_REASONS) abierto o que terminó en una medida, o una decisión de la administración
//   general, con su motivo. Si moderación descarta el reporte, lo conservado se borra.
// - Cuándo: al borrarse la cuenta y, si se la suspende por un reporte urgente, también en ese momento: la suspensión cierra
//   sus sesiones y con ellas se pierden la IP y el dispositivo. Si la cuenta vuelve, esa copia se borra.
// - Qué: los datos para identificar a la persona y su charla con quien reportó. Nunca la ubicación ni los datos de salud.
// - Quién: nadie lo ve en el panel. Se saca desde el servidor, con legal-hold-export.ts, si lo pide la justicia.
import { and, eq, inArray, isNotNull, isNull, lte, notExists, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { deleteImageIfUnused, releaseEvidence, URGENT_REASONS } from "./moderation.js";
import { logAction } from "./staff.js";
import { activeSuspension } from "./suspensionStatus.js";

const { conversation, directMessage, legalHold, photo, profile, report, session, user } = schema;

/**
 * Cuánto se conserva. Es el plazo que tiene quien sufrió un daño para reclamarlo (Código Civil y Comercial, art. 2561).
 * Si hay una causa en curso, la administración general lo puede extender.
 */
export const HOLD_YEARS = 3;
export const HELD_ON_DELETION = "Conservó datos de una cuenta borrada, por un reporte urgente";
export const HELD_ON_SUSPENSION = "Conservó los datos de acceso de una cuenta suspendida, por un reporte urgente";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Reader = Pick<Tx, "select">;

type HeldConversation = {
  with: { id: string; name: string | null };
  messages: { id: string; from: string; kind: string; body: string | null; photoKey: string | null; at: string }[];
};
/** Una copia en un momento. Un caso puede tener dos: al decidirlo y al borrarse la cuenta. */
export type HeldCopy = {
  takenAt: string;
  account: Record<string, string | boolean | null>;
  sessions: { ip: string | null; userAgent: string | null; from: string; until: string }[];
  conversations: HeldConversation[];
};
export type HeldData = { copies: HeldCopy[]; reports: { id: string; reporterId: string | null }[] };

const inYears = (years: number, from = new Date()) => {
  const end = new Date(from);
  end.setUTCFullYear(end.getUTCFullYear() + years);
  return end;
};

export async function conversationWith(reader: Reader, userId: string, otherId: string) {
  const [userA, userB] = [userId, otherId].sort();
  const [found] = await reader.select({ id: conversation.id }).from(conversation)
    .where(and(eq(conversation.userA, userA), eq(conversation.userB, userB)));
  return found ?? null;
}

async function copyOf(reader: Reader, userId: string, others: string[]): Promise<HeldCopy | null> {
  const [a] = await reader.select({
    id: user.id, email: user.email, emailVerified: user.emailVerified, name: user.name, createdAt: user.createdAt,
    displayName: profile.displayName, birthdate: profile.birthdate, instagram: profile.instagramUsername, x: profile.xUsername,
    termsVersion: profile.termsVersion, termsAcceptedAt: profile.termsAcceptedAt, lastSeenAt: profile.lastSeenAt,
  }).from(user).leftJoin(profile, eq(profile.userId, user.id)).where(eq(user.id, userId));
  if (!a) return null;
  const sessions = await reader.select({ ip: session.ipAddress, userAgent: session.userAgent, from: session.createdAt, until: session.updatedAt })
    .from(session).where(eq(session.userId, userId)).orderBy(session.createdAt);
  const conversations: HeldConversation[] = [];
  for (const other of new Set(others)) {
    const found = await conversationWith(reader, userId, other);
    if (!found) continue;
    const [peer] = await reader.select({ name: profile.displayName }).from(profile).where(eq(profile.userId, other));
    const messages = await reader.select({
      id: directMessage.id, from: directMessage.senderId, kind: directMessage.kind, body: directMessage.body,
      photoKey: directMessage.photoKey, at: directMessage.createdAt,
    }).from(directMessage).where(eq(directMessage.conversationId, found.id)).orderBy(directMessage.createdAt, directMessage.id);
    conversations.push({ with: { id: other, name: peer?.name ?? null }, messages: messages.map((m) => ({ ...m, at: m.at.toISOString() })) });
  }
  return {
    takenAt: new Date().toISOString(),
    account: {
      ...a, createdAt: a.createdAt.toISOString(), termsAcceptedAt: a.termsAcceptedAt?.toISOString() ?? null, lastSeenAt: a.lastSeenAt?.toISOString() ?? null,
    },
    sessions: sessions.map((s) => ({ ...s, from: s.from.toISOString(), until: s.until.toISOString() })),
    conversations,
  };
}

const nameIn = (copy: HeldCopy) => String(copy.account.displayName ?? copy.account.name ?? "Cuenta sin perfil");
export const heldData = (json: string) => JSON.parse(json) as HeldData;

const urgentReports = (reader: Reader, userId: string) =>
  reader.select({ id: report.id, reporterId: report.reporterId, reason: report.reason }).from(report)
    .where(and(eq(report.targetUserId, userId), inArray(report.status, ["open", "actioned"]), inArray(report.reason, [...URGENT_REASONS])));

/** El caso de una cuenta por sus reportes urgentes. Si ya había uno (el de la suspensión), le suma la copia nueva. */
async function saveReportHold(tx: Tx, userId: string, reports: Awaited<ReturnType<typeof urgentReports>>, copy: HeldCopy, deletedAt: Date | null) {
  const [before] = await tx.select().from(legalHold)
    .where(and(eq(legalHold.userId, userId), eq(legalHold.source, "report"), isNull(legalHold.accountDeletedAt))).for("update");
  const data: HeldData = { copies: [...(before ? heldData(before.data).copies : []), copy], reports: reports.map(({ id, reporterId }) => ({ id, reporterId })) };
  const values = {
    name: nameIn(copy), reason: `Reportes por ${[...new Set(reports.map((r) => r.reason))].join(", ")}`,
    reportIds: reports.map((r) => r.id), data: JSON.stringify(data), accountDeletedAt: deletedAt, expiresAt: inYears(HOLD_YEARS),
  };
  if (before) await tx.update(legalHold).set(values).where(eq(legalHold.id, before.id));
  else await tx.insert(legalHold).values({ id: crypto.randomUUID(), userId, source: "report", ...values });
}

/**
 * Al suspender, antes de cerrar las sesiones: si hay un reporte urgente, guarda los datos de la cuenta y la IP y el
 * dispositivo de sus sesiones. Sin las charlas: siguen estando mientras exista la cuenta. Si falla, la suspensión sigue.
 */
export async function holdOnSuspension(userId: string) {
  try {
    await db.transaction(async (tx) => {
      const reports = await urgentReports(tx, userId);
      const copy = reports.length ? await copyOf(tx, userId, []) : null;
      if (!copy) return;
      await saveReportHold(tx, userId, reports, copy, null);
      await logAction(null, HELD_ON_SUSPENSION, userId, null, tx);
    });
  } catch (e) {
    console.error("No se pudieron conservar los datos de acceso de una cuenta suspendida", userId, e);
  }
}

/** Al borrarse una cuenta: conserva lo que corresponda y completa lo que ya se conservaba. Va en la misma transacción. */
export async function holdOnDeletion(tx: Tx, userId: string) {
  const reports = await urgentReports(tx, userId);
  const open = await tx.select().from(legalHold)
    .where(and(eq(legalHold.userId, userId), eq(legalHold.source, "manual"), isNull(legalHold.accountDeletedAt)));

  for (const hold of open) {
    const data = heldData(hold.data);
    const others = data.copies.flatMap((c) => c.conversations.map((conv) => conv.with.id));
    const copy = await copyOf(tx, userId, others);
    if (copy) data.copies.push(copy);
    await tx.update(legalHold).set({ data: JSON.stringify(data), accountDeletedAt: new Date() }).where(eq(legalHold.id, hold.id));
  }

  if (!reports.length) return;
  const copy = await copyOf(tx, userId, reports.flatMap((r) => (r.reporterId ? [r.reporterId] : [])));
  if (!copy) return;
  await saveReportHold(tx, userId, reports, copy, new Date());
  await logAction(null, HELD_ON_DELETION, userId, null, tx);
}

/** Las copias que se hicieron al suspender, de cuentas que ya volvieron (se reactivaron o venció el plazo): se borran. */
export async function dropLiftedHolds() {
  const gone = await db.delete(legalHold).where(and(
    eq(legalHold.source, "report"), isNull(legalHold.accountDeletedAt),
    notExists(db.select({ id: profile.userId }).from(profile).where(and(eq(profile.userId, legalHold.userId), activeSuspension()))),
  )).returning({ id: legalHold.id });
  return gone.length;
}

/**
 * La administración general decide conservar datos de una cuenta que sigue abierta: por ejemplo, porque alguien avisó por
 * mail que un encuentro terminó en un delito. Copia ahora (después se pueden desenviar mensajes) y otra vez si se borra.
 * Devuelve null si se pidió una charla que no existe.
 */
export async function holdManually(userId: string, { reason, withId, by }: { reason: string; withId?: string; by: string }) {
  return db.transaction(async (tx) => {
    const talk = withId ? await conversationWith(tx, userId, withId) : null;
    if (withId && !talk) return null;
    const copy = await copyOf(tx, userId, withId ? [withId] : []);
    if (!copy) return null;
    // Las fotos públicas del perfil y las de esa charla. Los álbumes privados, no.
    const pics = await tx.select({ key: photo.key, posterKey: photo.posterKey }).from(photo).where(and(eq(photo.userId, userId), eq(photo.isPrivate, false)));
    const sent = talk ? await tx.select({ key: directMessage.photoKey }).from(directMessage)
      .where(and(eq(directMessage.conversationId, talk.id), isNotNull(directMessage.photoKey))) : [];
    const fileKeys = [...new Set([...pics.flatMap((p) => [p.key, p.posterKey]), ...sent.map((m) => m.key)].filter((k) => k !== null))];
    const id = crypto.randomUUID();
    await tx.insert(legalHold).values({
      id, userId, source: "manual", name: nameIn(copy), reason, fileKeys, createdBy: by,
      data: JSON.stringify({ copies: [copy], reports: [] } satisfies HeldData), expiresAt: inYears(HOLD_YEARS),
    });
    await logAction(by, "Conservó datos por un posible delito", userId, reason, tx);
    return id;
  });
}

/** Al descartar reportes (o al vencer): se borra lo que se conservaba por ellos, con las charlas de quienes los mandaron. */
export async function releaseReportHolds(reportIds: string[]) {
  if (!reportIds.length) return;
  const holds = await db.select().from(legalHold)
    .where(and(eq(legalHold.source, "report"), or(...reportIds.map((id) => sql`${legalHold.reportIds} @> ${JSON.stringify([id])}::jsonb`))));
  for (const hold of holds) {
    const data = heldData(hold.data);
    data.reports = data.reports.filter((r) => !reportIds.includes(r.id));
    if (!data.reports.length) {
      await db.delete(legalHold).where(eq(legalHold.id, hold.id));
      continue;
    }
    const reporters = new Set(data.reports.map((r) => r.reporterId));
    for (const copy of data.copies) copy.conversations = copy.conversations.filter((c) => reporters.has(c.with.id));
    await db.update(legalHold).set({ data: JSON.stringify(data), reportIds: data.reports.map((r) => r.id) }).where(eq(legalHold.id, hold.id));
  }
}

/** Deja de conservar un caso, con los archivos que solo se guardaban por eso. */
export async function releaseHold(id: string) {
  const [hold] = await db.select({ source: legalHold.source, reportIds: legalHold.reportIds }).from(legalHold).where(eq(legalHold.id, id));
  if (!hold) return;
  // Los de un reporte se borran con las copias del reporte
  if (hold.source === "report") return releaseEvidence(hold.reportIds);
  const [gone] = await db.delete(legalHold).where(eq(legalHold.id, id)).returning({ keys: legalHold.fileKeys });
  for (const key of gone?.keys ?? []) await deleteImageIfUnused(key);
}

export async function purgeExpiredHolds() {
  const rows = await db.select({ id: legalHold.id, userId: legalHold.userId }).from(legalHold).where(lte(legalHold.expiresAt, new Date()));
  for (const { id, userId } of rows) {
    await releaseHold(id);
    await logAction(null, "Venció el plazo y se borraron datos conservados", userId);
  }
  return rows.length;
}

/** Un año más, contado desde el vencimiento que tenía. */
export async function extendHold(id: string) {
  const [hold] = await db.select({ userId: legalHold.userId, expiresAt: legalHold.expiresAt }).from(legalHold).where(eq(legalHold.id, id));
  if (!hold) return null;
  const expiresAt = inYears(1, hold.expiresAt);
  await db.update(legalHold).set({ expiresAt }).where(eq(legalHold.id, id));
  return { userId: hold.userId, expiresAt };
}
