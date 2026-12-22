import { setTimeout as wait } from "node:timers/promises";
import { and, asc, gt, sql } from "drizzle-orm";
import type { PgColumn, PgTable } from "drizzle-orm/pg-core";
import { encrypt, ENCRYPTED_SHAPE } from "../crypt.js";
import type { DB } from "./index.js";
import { appeal, directMessage, groupJoinRequest, groupMessage, modAction, report } from "./schema.js";

const BATCH = 500;
/** Descanso entre tandas, para no acaparar la base mientras la gente usa la app. */
const PAUSE_MS = 50;

/** Cada texto que se cifra: la tabla, su id y la columna. */
type Target = { table: PgTable; id: PgColumn; column: PgColumn };
const target = <T extends PgTable>(table: T, id: PgColumn, field: keyof T["_"]["columns"] & string): Target =>
  ({ table, id, column: (table as unknown as Record<string, PgColumn>)[field] });

/** Los textos que escribe la gente y que se guardaron sin cifrar antes de que su columna pasara a cifrarse. */
const TARGETS: Target[] = [
  target(directMessage, directMessage.id, "body"),
  target(groupMessage, groupMessage.id, "body"),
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
 * Cifra los textos que se guardaron antes del cifrado: mensajes privados y de grupos, reportes, pedidos de revisión, el
 * Registro de moderación y los mensajes al pedir entrar a un grupo.
 * Va de a tandas y en segundo plano: con muchos datos no frena el arranque. Mientras tanto, lo viejo se sigue leyendo
 * bien (ver encryptedMessageText en crypt.ts). Se puede cortar y volver a correr: retoma solo.
 */
export async function encryptLegacyMessages(db: DB) {
  let total = 0;
  for (const target of TARGETS) {
    let after = "";
    for (;;) {
      const done = await encryptBatch(db, target, after);
      total += done.count;
      if (done.count < BATCH) break;
      after = done.last;
      await wait(PAUSE_MS);
    }
  }
  return total;
}

/**
 * Una tanda, con sus filas bloqueadas entre que se leen y se escriben: si alguien borra un mensaje justo ahí, el texto
 * borrado no vuelve. Las filas que otro pedido está tocando se saltean, así nadie espera ni se traban entre sí; si
 * alguna quedó sin cifrar, se cifra en el próximo arranque. Los textos vacíos (mensajes borrados) quedan como están.
 */
async function encryptBatch(db: DB, { table, id, column }: Target, after: string) {
  return db.transaction(async (tx) => {
    // El texto crudo (sql``, sin pasar por la columna cifrada) para decidir qué falta cifrar
    const rows = await tx.select({ id: sql<string>`${id}`, raw: sql<string>`${column}` }).from(table)
      .where(and(gt(id, after), sql`${column} <> '' and ${column} !~ ${ENCRYPTED_SHAPE.source}`))
      .orderBy(asc(id))
      .limit(BATCH)
      .for("update", { skipLocked: true });
    if (!rows.length) return { count: 0, last: after };
    const values = sql.join(rows.map((r) => sql`(${r.id}, ${encrypt(r.raw)})`), sql`, `);
    await tx.execute(sql`
      update ${table} set ${sql.identifier(column.name)} = d.value
      from (values ${values}) as d(id, value) where ${id} = d.id`);
    return { count: rows.length, last: rows[rows.length - 1].id };
  });
}
