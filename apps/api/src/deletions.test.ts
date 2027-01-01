import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readdir, rm, rmdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import sharp from "sharp";

test("la cola durable reintenta los archivos que no se pudieron borrar", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-borrados-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { deleteFileDurably, queueFileDeletion, sweepPendingDeletions } = await import("./deletions.js");
  const { readImage, saveImage } = await import("./storage.js");

  // Si el archivo se puede borrar en el momento, no queda nada anotado.
  const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: "violet" } }).png().toBuffer();
  // Las historias se guardan en JPEG: se borran igual, con su miniatura.
  for (const format of ["webp", "jpeg"] as const) {
    const key = await saveImage(png, format);
    assert.ok(await readImage(key, "thumb"));
    await deleteFileDurably(key, "prueba");
    assert.equal(await readImage(key), null);
    const left = await readdir(join(dir, "uploads"), { recursive: true });
    assert.deepEqual(left.filter((name) => name.includes(key)), []);
  }
  assert.equal((await db.select().from(schema.fileDeletion)).length, 0);

  // Si falla, queda anotado con el error y sin intentos todavía.
  const fail = async () => { throw new Error("el almacenamiento no responde"); };
  const pendingKey = "00000000-0000-4000-8000-000000000000.webp";
  await deleteFileDurably(pendingKey, "prueba", fail);
  let [row] = await db.select().from(schema.fileDeletion);
  assert.equal(row.key, pendingKey);
  assert.equal(row.attempts, 0);
  assert.equal(row.lastError, "el almacenamiento no responde");

  // Anotarlo dos veces no duplica la fila.
  await queueFileDeletion(pendingKey, "prueba de nuevo");
  assert.equal((await db.select().from(schema.fileDeletion)).length, 1);

  // Un reintento que también falla suma el intento y lo deja para más adelante.
  assert.deepEqual(await sweepPendingDeletions(50, fail), { deleted: 0, failed: 1, skipped: 0 });
  [row] = await db.select().from(schema.fileDeletion);
  assert.equal(row.attempts, 1);
  assert.ok(row.nextAttemptAt.getTime() > Date.now());

  // Antes de la espera no se vuelve a intentar.
  assert.deepEqual(await sweepPendingDeletions(50, async () => {}, new Date(Date.now() + 1_000)), { deleted: 0, failed: 0, skipped: 0 });
  assert.equal((await db.select().from(schema.fileDeletion)).length, 1);

  // Si mientras estaba en la cola pasó a ser prueba de un reporte, no se borra y sale de la cola.
  assert.deepEqual(
    await sweepPendingDeletions(50, async () => { throw new Error("no se tiene que llamar"); }, new Date(Date.now() + 2 * 24 * 3_600_000), async () => true),
    { deleted: 0, failed: 0, skipped: 1 },
  );
  assert.equal((await db.select().from(schema.fileDeletion)).length, 0);

  // Si no es prueba, pasada la espera el borrado sale y la fila desaparece.
  await deleteFileDurably(pendingKey, "prueba", fail);
  assert.deepEqual(
    await sweepPendingDeletions(50, async () => {}, new Date(Date.now() + 2 * 24 * 3_600_000)),
    { deleted: 1, failed: 0, skipped: 0 },
  );
  assert.equal((await db.select().from(schema.fileDeletion)).length, 0);

  // Con una falla de verdad del disco (hay una carpeta donde va el archivo), el borrado de una foto cualquiera de la
  // app no se pierde: queda anotado, y sale cuando el disco vuelve a responder.
  const { deleteImageUnlessEvidence, isEvidence } = await import("./moderation.js");
  const stuckKey = "00000000-0000-4000-8000-000000000001.webp";
  const stuck = join(dir, "uploads", stuckKey);
  await mkdir(stuck);
  await deleteImageUnlessEvidence(stuckKey);
  [row] = await db.select().from(schema.fileDeletion);
  assert.equal(row.key, stuckKey);
  assert.ok(row.lastError);
  await rmdir(stuck);
  await writeFile(stuck, "foto");
  assert.deepEqual(await sweepPendingDeletions(50, undefined, new Date(Date.now() + 1_000), isEvidence), { deleted: 1, failed: 0, skipped: 0 });
  await assert.rejects(access(stuck));
  assert.equal((await db.select().from(schema.fileDeletion)).length, 0);
});
