import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

const DAY = 86_400_000;

test("Tropiezos: se cuentan veces por ruta, sin IDs, y se suman en la base", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-tropiezos-"));
  Object.assign(process.env, { DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: "http://localhost:3001", SMTP_URL: "" });
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    try { await closeDb(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  await runMigrations();
  const { countTrips, flushTrips, recentTrips, sweepTrips, SLOW_MS } = await import("./trips.js");

  // Armada como la de verdad: el contador primero, un tope después, rutas montadas y un 404 al final
  const status = (n: number) => { throw new HTTPException(n as 400, { message: "x" }); };
  const routes = new Hono();
  routes.use("/admin/*", async (_c, next) => next());
  routes.get("/admin/stats", () => status(403));
  routes.get("/users/all", (c) => c.json([]));
  routes.get("/users/:id", (c) => status(Number(c.req.query("status"))));
  routes.post("/users/:id/photo", (c) => c.json({}));
  const app = new Hono();
  app.use("/api/*", countTrips);
  app.use("/api/*", async (c, next) => (c.req.query("grande") ? c.json({}, 413) : next()));
  app.all("/api/auth/*", (c) => c.json({}, 401));
  app.route("/api", routes);
  app.all("/api/*", (c) => c.json({}, 404));
  app.onError((e, c) => (e instanceof HTTPException ? c.json({}, e.status) : c.json({}, 500)));
  const hit = async (url: string, init?: RequestInit) => { await app.request(`http://localhost${url}`, init); };

  for (const code of [400, 404, 401, 429, 500, 503]) await hit(`/api/users/persona-secreta?status=${code}`);
  await hit("/api/users/all");
  await hit("/api/users/persona-secreta/photo?grande=1", { method: "POST" });
  await hit("/api/auth/sign-in/email", { method: "POST" });
  // No se cuentan: otra dirección de auth (puede traer un token), moderación y lo que no existe
  await hit("/api/auth/reset-password/token-secreto");
  await hit("/api/admin/stats");
  await hit("/api/no-existe/persona-secreta");

  // Una lenta: el reloj avanza mientras contesta. Al subir algo, la demora no cuenta
  let clock = 0;
  const now = t.mock.method(performance, "now", () => (clock += SLOW_MS + 1));
  await hit("/api/users/all");
  await hit("/api/users/x/photo", { method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" } });
  now.mock.restore();

  await flushTrips();
  const expected = [
    { route: "GET /users/:id", total: 6, rejected: 2, limited: 1, failed: 2, slow: 0 },
    { route: "GET /users/all", total: 2, rejected: 0, limited: 0, failed: 0, slow: 1 },
    { route: "POST /auth/sign-in/email", total: 1, rejected: 1, limited: 0, failed: 0, slow: 0 },
    { route: "POST /users/:id/photo", total: 2, rejected: 1, limited: 0, failed: 0, slow: 0 },
  ];
  assert.deepEqual(await recentTrips(), expected);
  assert.doesNotMatch(JSON.stringify(await db.select().from(schema.tripDaily)), /secret/);

  // Otra tanda (u otro proceso) se suma a la misma fila
  await hit("/api/users/otra?status=500");
  await flushTrips();
  await flushTrips();
  assert.deepEqual((await recentTrips())[0], { ...expected[0], total: 7, failed: 3 });

  // Si la base falla, no se pierde lo contado
  await hit("/api/users/otra?status=500");
  const insert = t.mock.method(db, "insert", () => { throw new Error("sin base"); });
  await assert.rejects(flushTrips());
  insert.mock.restore();
  await flushTrips();
  assert.equal((await recentTrips())[0].failed, 4);

  // Pasados 7 días no se muestra, y a los 90 se borra
  assert.deepEqual(await recentTrips(Date.now() + 8 * DAY), []);
  await sweepTrips(Date.now() + 80 * DAY);
  assert.notEqual((await db.select().from(schema.tripDaily)).length, 0);
  await sweepTrips(Date.now() + 92 * DAY);
  assert.equal((await db.select().from(schema.tripDaily)).length, 0);
});
