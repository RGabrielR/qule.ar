import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";

/**
 * La configuración privada de moderación (moderationConfig.ts): ajusta umbrales y suma señales sin que estén en el
 * código público. Acá se arma un archivo de prueba antes de cargar los módulos, como hace el servidor al arrancar.
 */

const dir = await mkdtemp(path.join(tmpdir(), "qule-modconfig-"));
process.env.DATA_DIR = dir;
process.env.DATA_KEY ??= randomBytes(32).toString("base64");
const file = path.join(dir, "moderacion.json");
await writeFile(file, JSON.stringify({
  thresholds: { autoHideReporters: 7, reportSpamWindowMinutes: 30 },
  patterns: { minorSignals: ["\\bpalabra-clave-de-prueba\\b"], groupServices: ["\\bsesiones privadas\\b"] },
}));
process.env.MODERATION_CONFIG = file;

const { runMigrations, closeDb } = await import("./db/index.js");
const { parseModerationConfig } = await import("./moderationConfig.js");
const { AUTO_HIDE_REPORTERS, forbiddenGroupText, minorSignal } = await import("./moderation.js");
const { AUTO_SUSPEND_REPORTERS, AUTO_SUSPEND_DAYS } = await import("./autoSuspend.js");
const { REPORT_SPAM_WINDOW_MS } = await import("./reportSpam.js");

await runMigrations();

after(async () => {
  await closeDb();
  await rm(dir, { recursive: true, force: true });
});

test("los umbrales del archivo reemplazan a los de por defecto, y los que no están quedan como siempre", () => {
  assert.equal(AUTO_HIDE_REPORTERS, 7);
  assert.equal(REPORT_SPAM_WINDOW_MS, 30 * 60 * 1000);
  assert.equal(AUTO_SUSPEND_REPORTERS, 5);
  assert.equal(AUTO_SUSPEND_DAYS, 21);
});

test("los patrones del archivo se suman a los del código, sin sacar ninguno", () => {
  assert.equal(minorSignal("Hola, PALABRA-CLAVE-DE-PRUEBA acá"), "palabra-clave-de-prueba");
  assert.equal(minorSignal("busco menorcitos"), "menorcitos", "las señales del código siguen");
  assert.equal(minorSignal("charla de jardinería"), null);
  // Las señales de menores también frenan grupos
  assert.equal(forbiddenGroupText("Grupo palabra-clave-de-prueba")?.kind, "menores");
  assert.equal(forbiddenGroupText("Sesiones privadas en Palermo")?.kind, "servicios");
  assert.equal(forbiddenGroupText("Masajes")?.kind, "servicios", "los patrones del código siguen");
  assert.equal(forbiddenGroupText("Club de lectura"), null);
});

test("un archivo inválido no se acepta: mejor que no arranque a que modere con reglas que no son", () => {
  assert.throws(() => parseModerationConfig(JSON.stringify({ thresholds: { autoHideReporters: 0 } })), /autoHideReporters/);
  assert.throws(() => parseModerationConfig(JSON.stringify({ thresholds: { inventado: 3 } })), /inválida/);
  assert.throws(() => parseModerationConfig(JSON.stringify({ patterns: { minorSignals: ["(sin cerrar"] } })), /minorSignals/);
  assert.throws(() => parseModerationConfig("{ no es json"));
  assert.deepEqual(parseModerationConfig("{}"), { thresholds: {}, patterns: {} });
});

test("el ejemplo del repositorio es válido", async () => {
  const { readFile } = await import("node:fs/promises");
  const example = await readFile(new URL("../../../docs/moderacion-config.example.json", import.meta.url), "utf8");
  assert.doesNotThrow(() => parseModerationConfig(example));
});
