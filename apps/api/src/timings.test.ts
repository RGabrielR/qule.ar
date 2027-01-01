import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

const DAY = 86_400_000;

test("Cuánto tarda cada pantalla: se suma en tramos, sin saber de quién es", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-tiempos-"));
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: "http://localhost:3001", SMTP_URL: "",
    BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-tiempos",
  });
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    try { await closeDb(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  await runMigrations();
  const { flushTimings, MAX_PER_MINUTE, recentTimings, recordTimings, sweepTimings } = await import("./timings.js");
  const { metricsRoutes } = await import("./routes/metrics.js");
  const app = new Hono<AppEnv>().route("/api", metricsRoutes);
  const post = async (body: unknown) => (await app.request("http://localhost/api/timings", {
    method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body),
  })).status;
  const of = async (screen: string, now?: number) => (await recentTimings(now)).find((s) => s.screen === screen)?.result;

  // Solo pantallas conocidas y números razonables: por acá no puede entrar ningún otro dato
  for (const bad of ["{", {}, { timings: [] }, { timings: [{ screen: "/perfil/alguien", ms: 10 }] }, { timings: [{ screen: "yo", ms: -1 }] },
    { timings: [{ screen: "yo", ms: 60_001 }] }, { timings: Array.from({ length: 41 }, () => ({ screen: "yo", ms: 1 })) }]) {
    assert.equal(await post(bad), 400);
  }
  assert.equal((await app.request("http://localhost/api/metrics/timings")).status, 401);

  // 18 veces en la meta y 2 lentas: 9 de cada 10 llegan justo
  assert.equal(await post({ timings: [...Array.from({ length: 18 }, () => ({ screen: "gente", ms: 200 })), { screen: "gente", ms: 201 }, { screen: "gente", ms: 4000 }] }), 200);
  assert.equal(await post({ timings: [{ screen: "abrir-app", ms: 900 }] }), 200);
  await flushTimings();
  assert.deepEqual(await of("gente"), { n: 18, of: 20, most: 200 });
  assert.equal(await of("abrir-app"), null); // muy pocas veces
  assert.deepEqual(Object.keys((await db.select().from(schema.timingDaily))[0]).sort(), ["day", "screen", "times", "upTo"]);

  // Otra tanda se suma a la misma fila, y si la base falla no se pierde
  recordTimings([{ screen: "gente", ms: 4000 }]);
  const insert = t.mock.method(db, "insert", () => { throw new Error("sin base"); });
  await assert.rejects(flushTimings());
  insert.mock.restore();
  await flushTimings();
  await flushTimings();
  assert.deepEqual(await of("gente"), { n: 18, of: 21, most: 300 });

  // El tope del minuto, para todos juntos
  const later = Date.now() + 120_000;
  const full = Array.from({ length: MAX_PER_MINUTE }, () => ({ screen: "yo" as const, ms: 1 }));
  assert.equal(recordTimings(full, later), true);
  assert.equal(recordTimings([{ screen: "yo", ms: 1 }], later), false);
  assert.equal(recordTimings([{ screen: "yo", ms: 1 }], later + 60_000), true);

  assert.equal(await of("gente", Date.now() + 8 * DAY), null);
  await sweepTimings(Date.now() + 92 * DAY);
  assert.equal((await db.select().from(schema.timingDaily)).length, 0);
});
