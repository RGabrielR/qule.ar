import { asc, eq, lte } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { deleteStoredFileStrict } from "./storage.js";

/**
 * Cola durable de borrados. Si el almacenamiento no responde en el momento (por ejemplo, un hipo de S3 o del
 * disco), el archivo queda anotado en `file_deletion` y se reintenta con espera creciente. Así una historia
 * vencida, una cuenta borrada o una prueba descartada no dejan el archivo para siempre por un error pasajero.
 *
 * La corre el líder (server.ts) al arrancar y cada minuto. Es idempotente: borrar dos veces un archivo que ya
 * no está no es un error.
 */

const { fileDeletion } = schema;
const MAX_WAIT_MS = 6 * 60 * 60 * 1000;

type Deleter = (key: string) => Promise<void>;

function waitFor(attempts: number) {
  return Math.min(60_000 * 2 ** Math.min(Math.max(attempts - 1, 0), 9), MAX_WAIT_MS);
}

function messageOf(error: unknown) {
  return (error instanceof Error ? error.message : String(error)).slice(0, 500);
}

/** Anota un archivo para reintentar. Si ya estaba anotado, no lo duplica. */
export async function queueFileDeletion(key: string, reason: string, error?: unknown) {
  await db.insert(fileDeletion).values({
    key,
    reason,
    lastError: error ? messageOf(error) : null,
  }).onConflictDoNothing();
}

/** Intenta borrar ahora; si falla, lo deja anotado para el barrido. */
export async function deleteFileDurably(key: string, reason: string, remove: Deleter = deleteStoredFileStrict) {
  try {
    await remove(key);
  } catch (error) {
    // Si tampoco se puede anotar, al menos queda el error en el log del servidor.
    await queueFileDeletion(key, reason, error).catch((queueError) => {
      console.error(`No pudimos anotar el archivo ${key} para borrarlo después`, queueError);
    });
  }
}

let sweeping = false;

/**
 * Reintenta los borrados vencidos. `remove` y `now` se pueden cambiar en las pruebas para simular fallas y
 * adelantar el reloj; en producción siempre usa el borrado real y la hora actual.
 */
export async function sweepPendingDeletions(
  limit = 50,
  remove: Deleter = deleteStoredFileStrict,
  now = new Date(),
  keep?: (key: string) => Promise<boolean>,
) {
  if (sweeping) return { deleted: 0, failed: 0, skipped: 0 };
  sweeping = true;
  try {
    const rows = await db.select().from(fileDeletion)
      .where(lte(fileDeletion.nextAttemptAt, now))
      .orderBy(asc(fileDeletion.nextAttemptAt))
      .limit(limit);
    let deleted = 0;
    let failed = 0;
    let skipped = 0;
    for (const row of rows) {
      try {
        // Pudo convertirse en prueba de un reporte después de haberse encolado. En ese caso se saca de la cola:
        // si el reporte se descarta, releaseEvidence la vuelve a encolar.
        if (keep && await keep(row.key)) {
          await db.delete(fileDeletion).where(eq(fileDeletion.key, row.key));
          skipped += 1;
          continue;
        }
        await remove(row.key);
        // Se borra la fila recién después de que el archivo salió: si el proceso muere antes, se reintenta.
        await db.delete(fileDeletion).where(eq(fileDeletion.key, row.key));
        deleted += 1;
      } catch (error) {
        const attempts = row.attempts + 1;
        await db.update(fileDeletion).set({
          attempts,
          lastError: messageOf(error),
          nextAttemptAt: new Date(now.getTime() + waitFor(attempts)),
        }).where(eq(fileDeletion.key, row.key));
        failed += 1;
      }
    }
    return { deleted, failed, skipped };
  } finally {
    sweeping = false;
  }
}
