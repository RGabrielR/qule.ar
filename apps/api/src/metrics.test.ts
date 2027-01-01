import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

const DAY = 86_400_000;
// 26/12/2026 a las 6 de la mañana en Argentina
const NOW = Date.parse("2026-12-26T09:00:00Z");

test("Números de la app: totales correctos, sin IDs, una vez por día y con su propio permiso", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-numeros-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, DATA_KEY: randomBytes(32).toString("base64"), NODE_ENV: "test", APP_URL: origin,
    SMTP_URL: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-numeros-qule", ADMIN_USER_IDS: "",
  });
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    try { await closeDb(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  t.mock.method(console, "log", () => {});
  await runMigrations();
  const { computeMetrics, saveDailyMetrics } = await import("./metrics.js");

  const ago = (days: number) => new Date(NOW - days * DAY);
  /** `count` cuentas creadas hace `joined` días que entraron por última vez hace `seen` días. */
  async function people(prefix: string, count: number, joined: number, seen: number | null, extra: { suspendedAt?: Date } = {}) {
    const ids = Array.from({ length: count }, (_, i) => `${prefix}${i}`);
    await db.insert(schema.user).values(ids.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: seen !== null, createdAt: ago(joined) })));
    if (seen !== null) {
      await db.insert(schema.profile).values(ids.map((id) => ({
        userId: id, displayName: id, birthdate: "1990-01-01", createdAt: ago(joined), lastSeenAt: ago(seen), ...extra,
      })));
    }
    return ids;
  }
  let n = 0;
  const say = (conversationId: string, senderId: string, day: number) => ({ id: `m${n++}`, conversationId, senderId, body: "hola", createdAt: ago(day) });
  async function chat(a: string, b: string, day: number, answered: boolean) {
    const [userA, userB] = [a, b].sort();
    const id = `c-${a}-${b}`;
    await db.insert(schema.conversation).values({ id, userA, userB, createdAt: ago(day) });
    await db.insert(schema.directMessage).values([say(id, a, day), ...(answered ? [say(id, b, day - 0.1)] : [])]);
  }

  // Hace 24 días (semana 3): 30 que se quedan (con foto y charlas entre sí), 30 que escribieron sin respuesta y se
  // fueron, 20 que no hicieron nada y se fueron, 20 que ni completaron el perfil y 5 suspendidas
  const stay = await people("queda", 30, 24, 0.5);
  const alone = await people("sola", 30, 24, 20);
  await people("nada", 20, 24, 20);
  await people("sinperfil", 20, 24, null);
  await people("susp", 5, 24, 20, { suspendedAt: ago(19) });
  // Una cuenta vieja, de antes de las 12 semanas: recibe los mensajes, pero no entra en ninguna semana
  const [old] = await people("vieja", 1, 200, 40);
  await db.insert(schema.photo).values(stay.map((userId, i) => ({ id: `f${i}`, userId, key: `f${i}.webp`, createdAt: ago(23) })));
  // Una foto privada, o subida después de la primera semana, no cuenta
  await db.insert(schema.photo).values([
    { id: "privada", userId: alone[0], key: "privada.webp", isPrivate: true, createdAt: ago(23) },
    { id: "tarde", userId: alone[1], key: "tarde.webp", createdAt: ago(10) },
  ]);
  for (let i = 0; i < stay.length; i += 2) await chat(stay[i], stay[i + 1], 22, true);
  for (const id of alone) await chat(id, old, 22, false);

  const data = await computeMetrics(NOW);
  assert.deepEqual(data.active, { day: 30, week: 30, month: 80, signups: 0 });
  const step = (name: string) => data.funnel.find((f) => f.step === name)?.share;
  assert.deepEqual(step("confirmed"), { n: 85, of: 105 });
  assert.deepEqual(step("profile"), { n: 85, of: 105 });
  assert.deepEqual(step("photo"), { n: 30, of: 105 });
  assert.deepEqual(step("wrote"), { n: 60, of: 105 });
  assert.deepEqual(step("answered"), { n: 30, of: 105 });
  assert.deepEqual(data.stays.find((s) => s.step === "photo"), { step: "photo", did: { n: 30, of: 30 }, didNot: { n: 0, of: 50 } });
  // Nadie mandó un toque: de cero personas no se muestra nada
  assert.deepEqual(data.stays.find((s) => s.step === "toque"), { step: "toque", did: null, didNot: { n: 30, of: 80 } });
  assert.deepEqual(data.left, {
    total: 50, talked: { n: 0, of: 50 }, unanswered: { n: 30, of: 50 }, unreplied: { n: 0, of: 50 }, silent: { n: 20, of: 50 },
  });
  // Los que se fueron entraron por última vez a los 4 días. A los 30 días todavía no se llegó
  assert.deepEqual(data.weeks, [{ from: "2026-11-28", profiles: 80, d1: { n: 80, of: 80 }, d7: { n: 30, of: 80 }, d30: null }]);
  // Lo que se guarda no nombra a nadie
  assert.doesNotMatch(JSON.stringify(data), /queda\d|sola\d|vieja\d|example/);

  // Se guarda una vez por día, y solo de madrugada
  assert.equal(await saveDailyMetrics(NOW - 8 * DAY), true);
  assert.equal(await saveDailyMetrics(NOW + 8 * 3_600_000), false, "a las 14 no");
  assert.equal(await saveDailyMetrics(NOW), true);
  assert.equal(await saveDailyMetrics(NOW + 3_600_000), false, "ya está el de hoy");

  // Permisos: Números deja ver los números y nada más
  const { env } = await import("./env.js");
  const { auth } = await import("./auth.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { meRoutes } = await import("./routes/me.js");
  const { metricsRoutes } = await import("./routes/metrics.js");
  const { suggestionRoutes } = await import("./routes/suggestions.js");
  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  for (const routes of [meRoutes, adminRoutes, metricsRoutes, suggestionRoutes]) app.route("/api", routes);
  async function account(name: string) {
    const res = await app.request(new URL("/api/auth/sign-up/email", origin), {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name, email: `${name}@example.test`, password: "una frase sintética de prueba" }),
    });
    assert.equal(res.status, 200);
    const { user } = await res.json() as { user: { id: string } };
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, cookie: res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ") };
  }
  const get = (url: string, who?: { cookie: string }, init: RequestInit = {}) =>
    app.request(new URL(url, origin), { ...init, headers: { origin, "content-type": "application/json", ...(who && { cookie: who.cookie }) } });
  const [owner, dev, mod, nobody] = [await account("duena"), await account("dev"), await account("mod"), await account("nadie")];
  env.ADMIN_USER_IDS.push(owner.id);
  await db.insert(schema.staffPermission).values({ userId: mod.id, permission: "reports" });
  const given = await get("/api/admin/team", owner, { method: "POST", body: JSON.stringify({ account: dev.id, permissions: ["metrics"] }) });
  assert.equal(given.status, 200);

  assert.equal((await get("/api/metrics")).status, 401);
  assert.equal((await get("/api/metrics", nobody)).status, 403);
  assert.equal((await get("/api/metrics", mod)).status, 403);
  assert.equal((await get("/api/metrics", owner)).status, 200);
  const seen = await get("/api/metrics", dev);
  assert.equal(seen.status, 200);
  assert.equal(seen.headers.get("cache-control"), "no-store");
  const body = await seen.json();
  assert.equal(body.day, "2026-12-26");
  assert.deepEqual(body.data, data);
  assert.equal(body.previous.day, "2026-12-18");

  for (const url of ["/api/admin/stats", "/api/admin/reports", "/api/admin/suggestions", "/api/admin/team"]) {
    assert.equal((await get(url, dev)).status, 403, url);
  }
  const me = await (await get("/api/me", dev)).json();
  assert.deepEqual([me.user.isAdmin, me.user.access], [false, ["metrics"]]);
  assert.equal((await (await get("/api/me", mod)).json()).user.isAdmin, true);
});
