import { and, asc, gt, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { ENCRYPTED_SHAPE } from "../crypt.js";
import type { DB } from "./index.js";
import { appeal, directMessage, groupJoinRequest, modAction, report } from "./schema.js";

const BATCH = 500;

/** Cada texto que se cifra: la tabla, su id y la columna (por nombre, para escribirla de nuevo). */
type Target = { table: PgTable; id: PgColumn; field: string; column: PgColumn };
const target = <T extends PgTable>(table: T, id: PgColumn, field: keyof T["_"]["columns"] & string): Target =>
  ({ table, id, field, column: (table as unknown as Record<string, PgColumn>)[field] });

/** Los textos que escribe la gente y que se guardaron sin cifrar antes de que su columna pasara a cifrarse. */
const TARGETS: Target[] = [
  target(directMessage, directMessage.id, "body"),
  target(report, report.id, "messageBody"),
  target(report, report.id, "details"),
  target(report, report.id, "resolution"),
  target(appeal, appeal.id, "body"),
  target(appeal, appeal.id, "extra"),
  target(appeal, appeal.id, "response"),
  target(modAction, modAction.id, "details"),
  target(groupJoinRequest, groupJoinRequest.id, "message"),
];

/**
 * Cifra los textos que se guardaron antes del cifrado: mensajes privados, reportes, pedidos de revisión, el Registro de
 * moderación y los mensajes al pedir entrar a un grupo.
 * Va de a tandas y en segundo plano: con muchos datos no frena el arranque. Mientras tanto, lo viejo se sigue leyendo
 * bien (ver encryptedMessageText en crypt.ts). Se puede cortar y volver a correr: retoma solo.
 */
export async function encryptLegacyMessages(db: DB) {
  let total = 0;
  for (const { table, id, field, column } of TARGETS) {
    const notEncrypted = sql`${column} is not null and ${column} !~ ${ENCRYPTED_SHAPE.source}`;
    let after = "";
    for (;;) {
      // El texto crudo (sql``, sin pasar por la columna cifrada) para decidir qué falta cifrar
      const rows = await db.select({ id: sql<string>`${id}`, raw: sql<string>`${column}` }).from(table)
        .where(and(gt(id, after), notEncrypted))
        .orderBy(asc(id))
        .limit(BATCH);
      if (!rows.length) break;
      // Al escribir, la columna cifra el texto
      for (const r of rows) await db.update(table).set({ [field]: r.raw }).where(sql`${id} = ${r.id}`);
      total += rows.length;
      after = rows[rows.length - 1].id;
      // Deja respirar al resto de los pedidos entre tanda y tanda
      await new Promise((r) => setImmediate(r));
    }
  }
  return total;
}
