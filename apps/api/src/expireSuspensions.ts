import { MINOR_REASONS } from "@mortero/shared/reports";
import { and, eq, inArray, isNotNull, lte, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { logAction } from "./staff.js";

const { profile, report } = schema;

/** Cada cuánto revisa los vencimientos (ver server.ts). */
export const EXPIRE_EVERY_MINUTES = 30;
/** Se extiende con este margen: más que el intervalo, para que nada venza entre una corrida y la siguiente. */
const HOLD_MARGIN_MINUTES = EXPIRE_EVERY_MINUTES + 5;

/**
 * Una cuenta con un reporte abierto que involucra a menores no vuelve sola: si su suspensión está por vencer, se extiende un
 * día, hasta que alguien revise el reporte. Si se descarta, vence al día siguiente sin que nadie tenga que reactivarla.
 */
export async function holdMinorSuspensions() {
  return db.transaction(async (tx) => {
    const held = await tx.update(profile)
      .set({ suspendedUntil: sql`statement_timestamp() + interval '1 day'` })
      .where(and(
        isNotNull(profile.suspendedAt),
        lte(profile.suspendedUntil, sql`statement_timestamp() + make_interval(mins => ${HOLD_MARGIN_MINUTES}::int)`),
        sql`exists (${tx.select({ one: sql`1` }).from(report)
          .where(and(eq(report.targetUserId, profile.userId), eq(report.status, "open"), inArray(report.reason, [...MINOR_REASONS])))})`,
      ))
      .returning({ id: profile.userId });
    for (const { id } of held) await logAction(null, "Extendió una suspensión por un reporte sobre menores sin revisar", id, null, tx);
    return held.length;
  });
}

/** Devuelve las cuentas a la grilla y registra el vencimiento en la misma transacción. */
export async function expireSuspensions() {
  await holdMinorSuspensions();
  return db.transaction(async (tx) => {
    const expired = await tx.update(profile)
      .set({ suspendedAt: null, suspendedUntil: null, suspendReason: null, suspendedBy: null })
      .where(and(isNotNull(profile.suspendedAt), lte(profile.suspendedUntil, sql`statement_timestamp()`)))
      .returning({ id: profile.userId });
    for (const { id } of expired) await logAction(null, "Venció la suspensión", id, null, tx);
    return expired.length;
  });
}
