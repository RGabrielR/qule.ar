import { and, isNotNull, lte, sql } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { logAction } from "./staff.js";

const { profile } = schema;

/** Devuelve las cuentas a la grilla y registra el vencimiento en la misma transacción. */
export async function expireSuspensions() {
  return db.transaction(async (tx) => {
    const expired = await tx.update(profile)
      .set({ suspendedAt: null, suspendedUntil: null, suspendReason: null, suspendedBy: null })
      .where(and(isNotNull(profile.suspendedAt), lte(profile.suspendedUntil, sql`statement_timestamp()`)))
      .returning({ id: profile.userId });
    for (const { id } of expired) await logAction(null, "Venció la suspensión", id, null, tx);
    return expired.length;
  });
}
