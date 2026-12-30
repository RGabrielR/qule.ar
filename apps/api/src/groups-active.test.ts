import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Hono } from "hono";

test("Todos los grupos: activos=1 deja solo los que tienen mensajes recientes", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-grupos-activos-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const app = new Hono().route("/", groupRoutes);

  const credentials = { email: "ana@example.com", password: "clave-para-pruebas" };
  const { user } = await auth.api.signUpEmail({ body: { ...credentials, name: "ana" } });
  await db.insert(schema.profile).values({ userId: user.id, displayName: "ana", birthdate: "1990-01-01" });
  const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
  const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");

  const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000);
  await db.insert(schema.group).values([
    { id: "general", name: "General", isGeneral: true, lastMessageAt: daysAgo(0) },
    { id: "hoy", name: "De hoy", lastMessageAt: daysAgo(0) },
    { id: "quieto", name: "Quieto", lastMessageAt: daysAgo(10) },
    { id: "vacio", name: "Sin mensajes" },
    { id: "sacado", name: "Sacado", lastMessageAt: daysAgo(0), removedAt: daysAgo(0) },
  ]);

  const ids = async (query: string) => {
    const response = await app.request(`/groups/all${query}`, { headers: { cookie } });
    assert.equal(response.status, 200);
    return ((await response.json()) as { groups: { id: string }[] }).groups.map((g) => g.id).sort();
  };
  assert.deepEqual(await ids("?activos=1"), ["hoy"]);
  assert.deepEqual(await ids(""), ["hoy", "quieto", "vacio"], "sin el filtro, Explorar sigue igual");
});
