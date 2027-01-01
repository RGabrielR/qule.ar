/**
 * Saca los datos conservados de un caso (ver legalHold.ts), para responder un pedido de la justicia. Es la única forma de
 * verlos, y queda en el Registro. Escribe datos.json y los archivos, sin cifrar, en una carpeta nueva que solo puede leer
 * quien lo corre: entregalos por el medio que indique la autoridad y borrá la carpeta.
 * Suma SHA256SUMS, con la huella de cada archivo (también de datos.json): sirve para probar que nadie los cambió después.
 * Se comprueba con `sha256sum -c SHA256SUMS`. La huella de ese archivo queda en el Registro: anotala también en el acta.
 *
 *   docker exec mortero-app node --import tsx src/legal-hold-export.ts <id del caso> <carpeta nueva>
 */
import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { eq, inArray } from "drizzle-orm";
import { checkDataKey } from "./crypt.js";
import { closeDb, db, schema } from "./db/index.js";
import { decryptBlob } from "./fileCrypt.js";
import { heldData } from "./legalHold.js";
import { logAction } from "./staff.js";
import { getRawBlob } from "./storage.js";

const [id, out] = process.argv.slice(2);
if (!id || !out) throw new Error("Uso: legal-hold-export.ts <id del caso> <carpeta nueva>");
checkDataKey();

const { legalHold, report } = schema;
const [hold] = await db.select().from(legalHold).where(eq(legalHold.id, id));
if (!hold) throw new Error("Ese caso no existe");
const reports = hold.reportIds.length ? await db.select({
  id: report.id, reason: report.reason, details: report.details, message: report.messageBody, status: report.status,
  resolution: report.resolution, createdAt: report.createdAt, evidenceKeys: report.evidenceKeys, captureKey: report.captureKey,
}).from(report).where(inArray(report.id, hold.reportIds)) : [];

await mkdir(out, { mode: 0o700 }); // falla si ya existe: no pisa nada
const missing: string[] = [];
const sums: string[] = [];
const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");
async function save(name: string, data: Buffer | string) {
  await writeFile(path.join(out!, name), data, { mode: 0o600 });
  sums.push(`${sha256(data)}  ${name}`);
}
const keys = new Set([...hold.fileKeys, ...reports.flatMap((r) => [...r.evidenceKeys, ...(r.captureKey ? [r.captureKey] : [])])]);
for (const key of keys) {
  const raw = await getRawBlob(key);
  if (raw) await save(key.replaceAll("/", "_"), decryptBlob(raw));
  else missing.push(key);
}
const { copies } = heldData(hold.data);
await save("datos.json", JSON.stringify({
  caso: hold.id, cuenta: hold.userId, motivo: hold.reason, desde: hold.createdAt, cuentaBorrada: hold.accountDeletedAt, copias: copies, reportes: reports, archivosQueFaltan: missing,
}, null, 2));
const list = `${sums.join("\n")}\n`;
await writeFile(path.join(out, "SHA256SUMS"), list, { mode: 0o600 });
await logAction(null, "Se exportaron datos conservados desde el servidor", hold.userId, `Caso ${hold.id}. Huella de SHA256SUMS: ${sha256(list)}`);
console.log(`Listo: ${keys.size - missing.length} archivos, datos.json y SHA256SUMS en ${out}${missing.length ? ` (faltan ${missing.length})` : ""}`);
await closeDb();
