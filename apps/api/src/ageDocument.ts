// Verificar la edad con un documento. Se le ofrece a quien está suspendido porque parece menor de 18: manda una foto,
// una persona del equipo la mira y la aprueba o la rechaza. Es opcional, y siempre puede pedir una revisión sin mandarla.
//
// Es el dato más delicado que guarda la app: va cifrado y en su propia carpeta. Mientras espera la ve quien tiene el
// permiso Verificar edad. Ya revisada queda asociada a la cuenta, solo para la administración general (en Personas),
// hasta que la cuenta se borre, la persona mande otra en su lugar o la administración general la borre.
import { MINOR_REASONS } from "@mortero/shared/reports";
import { and, eq, gte, inArray, isNotNull, or, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { deleteAgeDocument } from "./storage.js";

const { ageDocument, profile, report } = schema;

export type AgeStatus = "requested" | "pending" | "approved" | "rejected";

/** Cuántas veces se puede mandar una foto por suspensión. */
export const MAX_AGE_ATTEMPTS = 3;
/** Si nadie la revisó en este plazo, se borra igual y se puede mandar de nuevo. */
export const AGE_DOCUMENT_DAYS = 30;

type Suspension = { userId: string; suspendedAt: Date };

/** De estas suspensiones, las que vienen de un reporte que involucra a menores. */
export async function minorSuspensions(rows: Suspension[]): Promise<Set<string>> {
  if (!rows.length) return new Set();
  const found = await db.selectDistinct({ id: report.targetUserId }).from(report)
    .where(and(inArray(report.reason, [...MINOR_REASONS]), or(...rows.map((r) => and(
      eq(report.targetUserId, r.userId),
      // Al suspender se cierran los reportes abiertos: los de esta suspensión se resolvieron desde ese momento
      or(eq(report.status, "open"), and(eq(report.status, "actioned"), gte(report.resolvedAt, r.suspendedAt))),
    )))));
  return new Set(found.flatMap((r) => (r.id ? [r.id] : [])));
}

export async function ageDocumentFor({ userId, suspendedAt }: Suspension) {
  const [row] = await db.select().from(ageDocument)
    .where(and(eq(ageDocument.userId, userId), eq(ageDocument.suspendedAt, suspendedAt)));
  return row ?? null;
}

/** Los archivos que todavía existen de esta cuenta, para borrarlos con ella. */
export async function ageDocumentKeys(userId: string): Promise<string[]> {
  const rows = await db.select({ key: ageDocument.fileKey }).from(ageDocument)
    .where(and(eq(ageDocument.userId, userId), isNotNull(ageDocument.fileKey)));
  return rows.flatMap((r) => (r.key ? [r.key] : []));
}

/** Borra el archivo y recién ahí lo olvida: si falla, la clave queda anotada y lo reintenta sweepAgeDocuments. */
export async function dropAgeFile(id: string, key: string) {
  if (!(await deleteAgeDocument(key))) return false;
  await db.update(ageDocument).set({ fileKey: null }).where(and(eq(ageDocument.id, id), eq(ageDocument.fileKey, key)));
  return true;
}

/**
 * Que no quede ningún documento sin revisar de más: los de suspensiones que ya terminaron (venció, se levantó por otro
 * lado), los que nadie revisó en AGE_DOCUMENT_DAYS y los que no se pudieron borrar cuando la persona se arrepintió.
 * Los ya revisados se quedan. Corre cada media hora.
 */
export async function sweepAgeDocuments(): Promise<number> {
  const rows = await db.select({
    id: ageDocument.id, key: ageDocument.fileKey, status: ageDocument.status,
    old: sql<boolean>`coalesce(${ageDocument.submittedAt} < now() - make_interval(days => ${AGE_DOCUMENT_DAYS}::int), false)`,
    over: sql<boolean>`${profile.suspendedAt} is distinct from ${ageDocument.suspendedAt}`,
  }).from(ageDocument).leftJoin(profile, eq(profile.userId, ageDocument.userId))
    .where(and(isNotNull(ageDocument.fileKey), inArray(ageDocument.status, ["pending", "requested"])));
  let dropped = 0;
  for (const row of rows) {
    if (row.status === "pending") {
      if (!row.old && !row.over) continue;
      // Primero deja de estar pendiente, así nadie la abre mientras se borra. El intento no cuenta: no fue culpa suya.
      const [taken] = await db.update(ageDocument).set({
        status: "requested", attempts: sql`greatest(${ageDocument.attempts} - 1, 0)`,
        response: row.over ? null : `No llegamos a revisarla en ${AGE_DOCUMENT_DAYS} días y la borramos. Podés mandarla de nuevo.`,
      }).where(and(eq(ageDocument.id, row.id), eq(ageDocument.status, "pending"))).returning({ id: ageDocument.id });
      if (!taken) continue;
    }
    if (await dropAgeFile(row.id, row.key!)) dropped++;
    else console.error("No se pudo borrar un documento de edad, se reintenta", row.id);
  }
  return dropped;
}
