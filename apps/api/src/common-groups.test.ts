import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

test("el perfil muestra los grupos en común, y ninguno en el que no estén las dos personas", async (t) => {
  // El 28 "Nadie brinda solo" descansa; los temporizadores siguen siendo los de verdad
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-28T15:00:00Z") });
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-comun-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATA_DIR: dataDir, DATABASE_URL: "", NODE_ENV: "test", APP_URL: origin, NOCHEBUENA_GROUP_ID: "nadie-brinda-solo", ADMIN_USER_IDS: "", ADMIN_EMAILS: "", SMTP_URL: "",
    SIGNUP_POW_BITS: "0", DATA_KEY: randomBytes(32).toString("base64"), BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-grupos-en-comun",
  });
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  t.after(async () => {
    try { await closeDb(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  t.mock.method(console, "log", () => {});
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { socialRoutes } = await import("./routes/social.js");
  const app = new Hono<AppEnv>();
  app.post("/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", socialRoutes);

  async function account(name: string) {
    const response = await app.request(origin + "/api/auth/sign-up/email", {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name, email: `${name}@example.test`, password: "contraseña local de pruebas" }),
    });
    assert.equal(response.status, 200);
    const { user } = await response.json() as { user: { id: string } };
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, cookie: response.headers.getSetCookie().map((line) => line.split(";", 1)[0]).join("; ") };
  }
  const [ana, luz, sol] = [await account("ana"), await account("luz"), await account("sol")];

  await db.insert(schema.group).values([
    { id: "libros", name: "Libros", photoKey: "libros.jpg", photoExplicit: true },
    { id: "asado", name: "Asado" },
    { id: "solo-luz", name: "Solo Luz" },
    { id: "solo-ana", name: "Solo Ana" },
    { id: "de-baja", name: "De baja", removedAt: new Date() },
    { id: "oculto", name: "Oculto por precaución" },
    { id: "nadie-brinda-solo", name: "Nadie brinda solo" },
    { id: "charla-general", name: "General", isGeneral: true },
  ]);
  const join = (userId: string, ids: string[]) =>
    db.insert(schema.groupMember).values(ids.map((groupId) => ({ groupId, userId }))).onConflictDoNothing();
  await join(ana.id, ["libros", "asado", "solo-ana", "de-baja", "oculto", "nadie-brinda-solo", "charla-general"]);
  await join(luz.id, ["libros", "asado", "solo-luz", "de-baja", "oculto", "nadie-brinda-solo", "charla-general"]);
  // Reportes urgentes de personas distintas, sin revisar: el grupo queda oculto por precaución
  const { AUTO_HIDE_REPORTERS } = await import("./moderation.js");
  const { URGENT_REASONS } = await import("@mortero/shared/reports");
  const reporters = Array.from({ length: AUTO_HIDE_REPORTERS }, (_, i) => `reporta-${i}`);
  await db.insert(schema.user).values(reporters.map((id) => ({ id, name: id, email: `${id}@example.test` })));
  await db.insert(schema.report).values(reporters.map((id) => ({ id, reporterId: id, groupId: "oculto", reason: URGENT_REASONS[0]! })));

  const common = async (viewer: { cookie: string }, id: string) => {
    const response = await app.request(`${origin}/api/users/${id}`, { headers: { origin, cookie: viewer.cookie } });
    assert.equal(response.status, 200);
    return (await response.json() as { commonGroups: { id: string; name: string; photo: string | null }[] }).commonGroups;
  };
  const both = await common(ana, luz.id);
  assert.deepEqual(both.map((g) => g.id), ["asado", "libros"]);
  assert.deepEqual(Object.keys(both[0]!).sort(), ["id", "name", "photo"]);
  assert.equal((both[1] as { photoExplicit?: boolean }).photoExplicit, true, "la foto marcada como explícita va tapada también acá");
  assert.equal(both[0]!.photo, null);
  assert.match(both[1]!.photo!, /libros/);
  assert.deepEqual(await common(luz, ana.id), both, "se ve igual de los dos lados");
  assert.deepEqual(await common(sol, luz.id), [], "quien no comparte ninguno no ve en cuáles está");
  assert.deepEqual(await common(ana, ana.id), []);

  // La noche del 31 vuelve a estar abierto; el oculto sigue afuera hasta que moderación lo revise
  t.mock.timers.setTime(Date.parse("2027-01-01T01:00:00Z"));
  assert.deepEqual((await common(ana, luz.id)).map((g) => g.id), ["asado", "libros", "nadie-brinda-solo"]);
  await db.update(schema.report).set({ status: "dismissed" });
  assert.deepEqual((await common(ana, luz.id)).map((g) => g.id), ["asado", "libros", "nadie-brinda-solo", "oculto"]);
});
