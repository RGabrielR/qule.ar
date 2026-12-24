// Verificar la edad con un documento (ver ageDocument.ts). La persona suspendida usa /appeal/age, dentro de lo único a
// lo que puede entrar (requireUser en lib.ts). El equipo la revisa desde el panel, en /admin/age.
import { and, asc, desc, eq, inArray, isNotNull, lt, sql } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { z } from "zod";
import { ageDocumentFor, dropAgeFile, MAX_AGE_ATTEMPTS, minorSuspensions, type AgeStatus } from "../ageDocument.js";
import { db, schema } from "../db/index.js";
import { authorsFor, newId, requireUser, type AppEnv } from "../lib.js";
import { ageRequestedMail, appealReviewedMail, sendMail } from "../mail.js";
import { limit } from "../ratelimit.js";
import { logAction, notifyStaff, requireAccess, staffIdsWith } from "../staff.js";
import { deleteAgeDocument, InvalidImageError, MAX_UPLOAD_BYTES, readAgeDocument, saveAgeDocument } from "../storage.js";
import { activeSuspension } from "../suspensionStatus.js";
import { viewerLabel } from "../viewerLabel.js";
import { burnViewerMark } from "../viewerMark.js";

const { ageDocument, appeal, modAction, profile, user } = schema;

// ---------- La persona suspendida ----------

export const ageRoutes = new Hono<AppEnv>();

type Row = typeof ageDocument.$inferSelect;

/** Lo que ve la persona: sin quién la revisó. "available": se la ofrecemos y todavía no mandó nada. */
const view = (row: Row | null) => ({
  status: !row || row.status === "requested" ? "available" as const : row.status as Exclude<AgeStatus, "requested">,
  attemptsLeft: MAX_AGE_ATTEMPTS - (row?.attempts ?? 0),
  response: row?.response ?? null,
  submittedAt: row?.submittedAt?.toISOString() ?? null,
});

/** La suspensión actual y su verificación, si corresponde ofrecerla. */
async function offered(p: AppEnv["Variables"]["profile"]) {
  if (!p?.suspendedAt) return null;
  const suspension = { userId: p.userId, suspendedAt: p.suspendedAt };
  const row = await ageDocumentFor(suspension);
  if (!row && !(await minorSuspensions([suspension])).size) return null;
  return { ...suspension, row };
}

ageRoutes.get("/appeal/age", requireUser, async (c) => {
  c.header("Cache-Control", "no-store");
  const found = await offered(c.get("profile"));
  return c.json(found && view(found.row));
});

ageRoutes.post("/appeal/age", requireUser, async (c) => {
  const found = await offered(c.get("profile"));
  if (!found) throw new HTTPException(400, { message: "No hace falta que mandes un documento" });
  await limit(found.userId, "ageDocument");
  const sendable = (row: Row | null) => !row || (["requested", "rejected"].includes(row.status) && row.attempts < MAX_AGE_ATTEMPTS);
  const refused = () => new HTTPException(409, { message: "Ya no podés mandar otra foto. Si querés, pedí una revisión" });
  if (!sendable(found.row)) throw refused();
  const file = (await c.req.formData().catch(() => null))?.get("file");
  if (!(file instanceof File) || !file.size) throw new HTTPException(400, { message: "Elegí una foto" });
  if (file.size > MAX_UPLOAD_BYTES) throw new HTTPException(413, { message: "La foto supera los 12 MB" });
  let key: string;
  try {
    key = await saveAgeDocument(await file.arrayBuffer());
  } catch (e) {
    if (e instanceof InvalidImageError) throw new HTTPException(400, { message: "No pudimos leer esa foto. Probá con otra en JPG o PNG" });
    throw e;
  }
  let saved: Row | undefined;
  try {
    // La nueva reemplaza a la rechazada. Primero se borra la anterior: su clave no se puede perder
    if (found.row?.fileKey && !(await dropAgeFile(found.row.id, found.row.fileKey))) {
      throw new HTTPException(503, { message: "No pudimos reemplazar la foto anterior. Probá de nuevo en un rato" });
    }
    const sent = { status: "pending", fileKey: key, submittedAt: new Date(), response: null, reviewedBy: null, reviewedAt: null };
    [saved] = await db.insert(ageDocument)
      .values({ id: newId(), userId: found.userId, suspendedAt: found.suspendedAt, attempts: 1, ...sent })
      .onConflictDoUpdate({
        target: [ageDocument.userId, ageDocument.suspendedAt],
        set: { ...sent, attempts: sql`${ageDocument.attempts} + 1` },
        // Sin archivo anterior por borrar: si quedó uno, su clave no se puede perder
        setWhere: and(inArray(ageDocument.status, ["requested", "rejected"]), lt(ageDocument.attempts, MAX_AGE_ATTEMPTS), sql`${ageDocument.fileKey} is null`),
      }).returning();
  } finally {
    // Dos envíos a la vez, o falló la base: que no quede un documento suelto
    if (!saved) await deleteAgeDocument(key);
  }
  if (!saved) throw refused();
  void notifyStaff("ageVerification", { title: "Verificación de edad", body: "Hay una verificación de edad para revisar.", url: "/admin", tag: "verificar-edad" });
  return c.json(view(saved));
});

/** Arrepentirse: borra la foto mientras nadie la revisó. */
ageRoutes.delete("/appeal/age", requireUser, async (c) => {
  const found = await offered(c.get("profile"));
  if (!found?.row) throw new HTTPException(404, { message: "No hay ninguna foto para borrar" });
  await limit(found.userId, "ageDocument");
  const [row] = await db.update(ageDocument).set({ status: "requested" })
    .where(and(eq(ageDocument.id, found.row.id), eq(ageDocument.status, "pending"))).returning();
  if (!row) throw new HTTPException(409, { message: "Ya revisamos esa foto. Si querés que la borremos, escribinos a privacidad@qule.ar" });
  if (row.fileKey) await dropAgeFile(row.id, row.fileKey);
  return c.json(view(row));
});

// ---------- El equipo ----------

export const ageAdminRoutes = new Hono<AppEnv>();
ageAdminRoutes.use("*", async (c, next) => {
  c.header("Cache-Control", "no-store");
  await next();
});

const verify = requireAccess("ageVerification");

const SAW_PENDING = "Vio un documento para verificar la edad";
const SAW_KEPT = "Vio un documento de edad ya revisado";

/**
 * Últimos accesos: quién abrió un documento, cuándo y por qué. Sale del Registro, que solo ve la administración general:
 * esto lo ve también quien verifica edades, así alguien más controla.
 */
ageAdminRoutes.get("/accesses", requireAccess("owner", "ageVerification"), async (c) => {
  const userId = c.req.query("userId");
  const rows = await db.select().from(modAction)
    .where(and(inArray(modAction.action, [SAW_PENDING, SAW_KEPT]), userId ? eq(modAction.targetId, userId) : undefined))
    .orderBy(desc(modAction.createdAt)).limit(50);
  const people = await authorsFor([...new Set(rows.flatMap((r) => [r.actorId, r.targetId]).filter((id) => id !== null))], { realAge: true });
  const nameOf = (id: string | null) => (id && people.get(id)?.name) || "Cuenta borrada";
  return c.json(rows.map((r) => ({
    id: r.id, at: r.createdAt.toISOString(), by: nameOf(r.actorId), person: nameOf(r.targetId), reason: r.details ?? "Para revisar la verificación",
  })));
});

ageAdminRoutes.get("/", verify, async (c) => {
  const me = c.get("user").id;
  const rows = await db.select({
    id: ageDocument.id, userId: ageDocument.userId, submittedAt: ageDocument.submittedAt, attempts: ageDocument.attempts,
    suspendedAt: ageDocument.suspendedAt, reason: profile.suspendReason, by: profile.suspendedBy,
  }).from(ageDocument)
    .innerJoin(profile, and(eq(profile.userId, ageDocument.userId), eq(profile.suspendedAt, ageDocument.suspendedAt), activeSuspension()))
    .where(and(eq(ageDocument.status, "pending"), sql`${ageDocument.fileKey} is not null`))
    .orderBy(asc(ageDocument.submittedAt)).limit(100);
  const people = await authorsFor(rows.map((r) => r.userId), { realAge: true });
  const others = (await staffIdsWith("ageVerification")).some((id) => id !== me);
  return c.json(rows.map((r) => ({
    id: r.id,
    person: people.get(r.userId) ?? { id: r.userId, name: "Cuenta sin perfil", age: 0, photo: null },
    submittedAt: r.submittedAt!.toISOString(),
    suspendedAt: r.suspendedAt.toISOString(),
    suspendReason: r.reason,
    attempts: r.attempts,
    suspendedByMe: r.by === me,
    othersCanReview: others,
  })));
});

/** Una que espera revisión, de una suspensión que sigue vigente y que esta persona puede revisar. */
async function reviewable(id: string, me: string) {
  const [row] = await db.select({ doc: ageDocument, by: profile.suspendedBy }).from(ageDocument)
    .innerJoin(profile, and(eq(profile.userId, ageDocument.userId), eq(profile.suspendedAt, ageDocument.suspendedAt), activeSuspension()))
    .where(and(eq(ageDocument.id, id), eq(ageDocument.status, "pending")));
  if (!row) throw new HTTPException(404, { message: "Esa verificación ya no está pendiente" });
  if (row.doc.userId === me) throw new HTTPException(403, { message: "No podés revisar tu propia verificación" });
  if (row.by === me && (await staffIdsWith("ageVerification")).some((other) => other !== me)) {
    throw new HTTPException(403, { message: "Esta suspensión la hiciste vos: la tiene que revisar otra persona del equipo" });
  }
  return { ...row.doc, suspendedByMe: row.by === me };
}

/** La foto, con el nombre de quien la mira escrito encima. Cada vez que se abre queda en el Registro. */
ageAdminRoutes.get("/:id/photo", verify, async (c) => {
  const me = c.get("user").id;
  const row = await reviewable(c.req.param("id"), me);
  const image = row.fileKey && await readAgeDocument(row.fileKey);
  if (!image) throw new HTTPException(404, { message: "La foto ya no está disponible" });
  await logAction(me, SAW_PENDING, row.userId, "Para revisar la verificación");
  return c.body(new Uint8Array(await burnViewerMark(image, await viewerLabel(me))), 200, { "Content-Type": "image/webp" });
});

const decision = z.discriminatedUnion("decision", [
  // lift: false si la edad está bien pero la suspensión sigue por otra cosa (por ejemplo, una persona adulta que busca menores)
  z.object({ decision: z.literal("approve"), lift: z.boolean() }),
  z.object({ decision: z.literal("reject"), response: z.string().trim().min(10, "Escribí una respuesta para la persona").max(500) }),
]);

ageAdminRoutes.post("/:id/decide", verify, async (c) => {
  const me = c.get("user").id;
  const input = decision.parse(await c.req.json());
  const row = await reviewable(c.req.param("id"), me);
  const lift = input.decision === "approve" && input.lift;
  const response = input.decision === "reject" ? input.response
    : lift ? "Confirmamos tu edad y levantamos la suspensión."
    : "Confirmamos tu edad. La suspensión sigue por otro motivo: si querés que la revisemos, pedilo desde acá.";
  const action = input.decision === "reject" ? "Rechazó una verificación de edad"
    : lift ? "Aprobó una verificación de edad y levantó la suspensión" : "Aprobó una verificación de edad y mantuvo la suspensión";
  await db.transaction(async (tx) => {
    const [taken] = await tx.update(ageDocument)
      .set({ status: input.decision === "reject" ? "rejected" : "approved", response, reviewedBy: me, reviewedAt: new Date() })
      .where(and(eq(ageDocument.id, row.id), eq(ageDocument.status, "pending"))).returning({ id: ageDocument.id });
    if (!taken) throw new HTTPException(409, { message: "Esa verificación ya no está pendiente" });
    if (lift) {
      const [lifted] = await tx.update(profile).set({ suspendedAt: null, suspendedUntil: null, suspendReason: null, suspendedBy: null })
        .where(and(eq(profile.userId, row.userId), eq(profile.suspendedAt, row.suspendedAt))).returning({ id: profile.userId });
      if (!lifted) throw new HTTPException(409, { message: "Esa suspensión ya cambió" });
      await tx.update(appeal).set({ status: "lifted", response, reviewedBy: me, reviewedAt: new Date() })
        .where(and(eq(appeal.userId, row.userId), eq(appeal.suspendedAt, row.suspendedAt), eq(appeal.status, "open")));
    }
    await tx.insert(modAction).values({
      id: newId(), actorId: me, action, targetId: row.userId,
      details: row.suspendedByMe ? "La revisó la misma persona que suspendió" : null,
    });
  });
  const [u] = await db.select({ email: user.email }).from(user).where(eq(user.id, row.userId));
  if (u) void sendMail(appealReviewedMail(u.email, lift), "account");
  return c.json({ ok: true });
});

/** Una ya revisada, con su foto. Solo la administración general, desde la ficha de la cuenta en Personas. */
async function kept(id: string) {
  const [row] = await db.select().from(ageDocument)
    .where(and(eq(ageDocument.id, id), inArray(ageDocument.status, ["approved", "rejected"]), isNotNull(ageDocument.fileKey)));
  if (!row) throw new HTTPException(404, { message: "Esa foto ya no está" });
  return { ...row, fileKey: row.fileKey! };
}

/** Abrirla pide un motivo, que queda en el Registro y en Últimos accesos. Por POST: así no queda en la dirección. */
ageAdminRoutes.post("/kept/:id/photo", requireAccess("owner"), async (c) => {
  const me = c.get("user").id;
  const { reason } = z.object({ reason: z.string().trim().min(10, "Contá para qué la abrís").max(300) }).parse(await c.req.json());
  const row = await kept(c.req.param("id"));
  const image = await readAgeDocument(row.fileKey);
  if (!image) throw new HTTPException(404, { message: "Esa foto ya no está" });
  await logAction(me, SAW_KEPT, row.userId, reason);
  return c.body(new Uint8Array(await burnViewerMark(image, await viewerLabel(me))), 200, { "Content-Type": "image/webp" });
});

/** Por ejemplo, si la persona pide que se borre. El resultado queda. */
ageAdminRoutes.delete("/kept/:id", requireAccess("owner"), async (c) => {
  const row = await kept(c.req.param("id"));
  if (!(await dropAgeFile(row.id, row.fileKey))) throw new HTTPException(503, { message: "No pudimos borrarla. Probá de nuevo en un rato" });
  await logAction(c.get("user").id, "Borró un documento de edad ya revisado", row.userId);
  return c.json({ ok: true });
});

/** Ofrecerle la verificación a alguien suspendido sin un reporte por menor de edad (por ejemplo, desde Personas). */
ageAdminRoutes.post("/request/:userId", requireAccess("sanctions"), async (c) => {
  const target = c.req.param("userId");
  const [p] = await db.select({ at: profile.suspendedAt, email: user.email }).from(profile)
    .innerJoin(user, eq(user.id, profile.userId)).where(and(eq(profile.userId, target), activeSuspension()));
  if (!p?.at) throw new HTTPException(409, { message: "Esa cuenta no está suspendida" });
  const [row] = await db.insert(ageDocument).values({ id: newId(), userId: target, suspendedAt: p.at, status: "requested" })
    .onConflictDoNothing().returning({ id: ageDocument.id });
  if (!row) throw new HTTPException(409, { message: "Ya le ofrecimos verificar su edad" });
  await logAction(c.get("user").id, "Le ofreció verificar su edad", target);
  void sendMail(ageRequestedMail(p.email), "account");
  return c.json({ ok: true });
});
