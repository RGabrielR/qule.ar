import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/** "Sus grupos" en el perfil (ownedGroups.ts): solo si la persona lo eligió, y solo los que tiene a cargo. */
test("el perfil muestra los grupos de su dueño solo si eligió mostrarlos", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-sus-grupos-"));
  const origin = "http://localhost:3001";
  // Sin fechas: el grupo de Nochebuena solo se usa en la última parte
  delete process.env.NOCHEBUENA_GROUP_ID;
  Object.assign(process.env, {
    DATA_DIR: dataDir, DATABASE_URL: "", NODE_ENV: "test", APP_URL: origin, ADMIN_USER_IDS: "", ADMIN_EMAILS: "", SMTP_URL: "",
    SIGNUP_POW_BITS: "0", DATA_KEY: randomBytes(32).toString("base64"), BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-sus-grupos",
  });
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  t.after(async () => {
    delete process.env.NOCHEBUENA_GROUP_ID;
    try { await closeDb(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  t.mock.method(console, "log", () => {});
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { nearbyRoutes } = await import("./routes/nearby.js");
  const app = new Hono<AppEnv>();
  app.post("/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", nearbyRoutes);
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
  const show = async (who: { cookie: string }, showGroups: unknown) => (await app.request(`${origin}/api/me/privacy`, {
    method: "PUT", headers: { origin, cookie: who.cookie, "content-type": "application/json" }, body: JSON.stringify({ showGroups }),
  })).status;
  const groups = async (viewer: { cookie: string }, id: string) => {
    const response = await app.request(`${origin}/api/users/${id}`, { headers: { origin, cookie: viewer.cookie } });
    assert.equal(response.status, 200);
    return (await response.json() as { groups: { id: string; name: string; photo: string | null; memberCount: number }[] }).groups;
  };

  await db.insert(schema.group).values([
    { id: "libros", name: "Libros", photoKey: "libros.jpg", photoExplicit: true },
    { id: "asado", name: "Asado" },
    { id: "modera", name: "Modera" },
    { id: "participa", name: "Participa" },
    { id: "de-baja", name: "De baja", removedAt: new Date() },
    { id: "charla-general", name: "General", isGeneral: true },
  ]);
  await db.insert(schema.groupMember).values([
    ...["libros", "asado", "de-baja", "charla-general"].map((groupId) => ({ groupId, userId: ana.id, role: "owner" })),
    { groupId: "modera", userId: ana.id, role: "moderator" },
    { groupId: "participa", userId: ana.id },
    { groupId: "libros", userId: luz.id },
  ]);

  await t.test("apagado de entrada: no lo ve nadie, ni ella en su perfil", async () => {
    assert.deepEqual(await groups(sol, ana.id), []);
    assert.deepEqual(await groups(luz, ana.id), [], "tampoco quien comparte un grupo");
    assert.deepEqual(await groups(ana, ana.id), []);
  });

  await t.test("prendido: los que tiene a cargo, con los de más gente primero", async () => {
    assert.equal(await show(ana, true), 200);
    const seen = await groups(sol, ana.id);
    assert.deepEqual(seen.map((g) => [g.id, g.memberCount]), [["libros", 2], ["asado", 1]]);
    assert.deepEqual(Object.keys(seen[0]!).sort(), ["id", "memberCount", "name", "photo", "photoExplicit"], "la foto marcada como explícita va tapada también acá");
    assert.deepEqual(Object.keys(seen[1]!).sort(), ["id", "memberCount", "name", "photo"]);
    assert.match(seen[0]!.photo!, /libros/);
    assert.equal(seen[1]!.photo, null);
    assert.deepEqual(await groups(ana, ana.id), seen, "ella ve lo mismo que los demás");
    assert.deepEqual(await groups(sol, luz.id), [], "cada quien elige por su cuenta");
  });

  await t.test("si el grupo pasa a otra persona, deja de estar en su perfil", async () => {
    await db.update(schema.groupMember).set({ role: "member" }).where(eq(schema.groupMember.groupId, "asado"));
    assert.deepEqual((await groups(sol, ana.id)).map((g) => g.id), ["libros"]);
    await db.update(schema.groupMember).set({ role: "owner" }).where(eq(schema.groupMember.groupId, "asado"));
  });

  await t.test("no aparece uno oculto por precaución ni Nadie brinda solo mientras descansa", async () => {
    for (const n of [1, 2, 3]) {
      const reporter = await account(`reporta${n}`);
      await db.insert(schema.report).values({ id: `r${n}`, reporterId: reporter.id, groupId: "asado", reason: "amenazas o violencia" });
    }
    assert.deepEqual((await groups(sol, ana.id)).map((g) => g.id), ["libros"]);
    process.env.NOCHEBUENA_GROUP_ID = "libros";
    t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-12-28T15:00:00Z") });
    const { ownedGroups } = await import("./ownedGroups.js");
    try {
      assert.deepEqual(await ownedGroups(ana.id), []);
    } finally {
      t.mock.timers.reset();
      delete process.env.NOCHEBUENA_GROUP_ID;
    }
  });

  await t.test("al apagarlo se dejan de ver, y a quien bloqueó no le abre el perfil", async () => {
    await db.insert(schema.block).values({ blockerId: ana.id, blockedId: sol.id });
    assert.equal((await app.request(`${origin}/api/users/${ana.id}`, { headers: { origin, cookie: sol.cookie } })).status, 404);
    assert.equal(await show(ana, false), 200);
    assert.deepEqual(await groups(luz, ana.id), []);
  });
});
