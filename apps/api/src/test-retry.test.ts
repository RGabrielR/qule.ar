import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/test.mjs", import.meta.url));
const crash = "Check failed: jit_page.has_value()";

/** Corre el script con un archivo de prueba inventado y devuelve si terminó bien y cuántas veces lo corrió. */
async function runScript(dir: string, name: string, body: string) {
  const file = path.join(dir, name);
  const runs = `${file}.veces`;
  await writeFile(runs, "");
  await writeFile(file, `
    import { appendFileSync, readFileSync, writeSync } from "node:fs";
    import { test } from "node:test";
    appendFileSync(${JSON.stringify(runs)}, "x");
    const first = readFileSync(${JSON.stringify(runs)}, "utf8").length === 1;
    test("inventada", () => { ${body} });
  `);
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const { ok, out } = await new Promise<{ ok: boolean; out: string }>((resolve) =>
    execFile(process.execPath, [script, file], { env }, (error, stdout) => resolve({ ok: !error, out: stdout })));
  const { readFile } = await import("node:fs/promises");
  return { ok, out, runs: (await readFile(runs, "utf8")).length };
}

test("las pruebas se repiten una vez solo si Node se cerró solo", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-reintento-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const die = `writeSync(2, "# ${crash}.\\n"); process.kill(process.pid, "SIGKILL");`;
  const [once, always, normal, fine] = await Promise.all([
    runScript(dir, "una-vez.test.mjs", `if (first) { ${die} }`),
    runScript(dir, "siempre.test.mjs", die),
    runScript(dir, "falla.test.mjs", `throw new Error("una falla de verdad");`),
    runScript(dir, "bien.test.mjs", ""),
  ]);
  assert.deepEqual([once.ok, once.runs], [true, 2], once.out);
  assert.deepEqual([always.ok, always.runs], [false, 2], always.out);
  assert.deepEqual([normal.ok, normal.runs], [false, 1], normal.out);
  assert.deepEqual([fine.ok, fine.runs], [true, 1], fine.out);
});
