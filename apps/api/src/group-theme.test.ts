import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Hono } from "hono";

test("el tema del grupo lo cambian el dueño y los moderadores, y lo ven todos", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-tema-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const app = new Hono().route("/", groupRoutes);

  await db.insert(schema.group).values([{ id: "grupo", name: "Grupo" }, { id: "de-todos", name: "General", isGeneral: true }]);
  async function member(name: string, role: string | null) {
    const credentials = { email: `${name}@example.com`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    if (role) await db.insert(schema.groupMember).values(["grupo", "de-todos"].map((groupId) => ({ groupId, userId: user.id, role })));
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    return {
      put: (theme: unknown, id = "grupo") => app.request(`/groups/${id}/theme`, {
        method: "PUT", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ theme }),
      }),
      seen: async () => (await (await app.request("/groups/grupo", { headers: { cookie } })).json() as { chatTheme: unknown }).chatTheme,
    };
  }
  const owner = await member("duena", "owner");
  const mod = await member("moderador", "moderator");
  const plain = await member("miembro", "member");
  const outsider = await member("afuera", null);

  assert.equal(await plain.seen(), null);
  const theme = { color: "mar", falling: ["estrellitas", "corazon"] };
  assert.equal((await plain.put(theme)).status, 403);
  assert.equal((await outsider.put(theme)).status, 403);
  assert.equal((await owner.put(theme)).status, 200);
  assert.deepEqual(await plain.seen(), theme);

  // Solo colores y cosas que existen, y hasta 5
  assert.equal((await owner.put({ color: "fucsia", falling: [] })).status, 400);
  assert.equal((await owner.put({ color: "mar", falling: ["../otra-cosa"] })).status, 400);
  assert.equal((await owner.put({ color: "mar", falling: ["hola", "fuego", "rayo", "lengua", "ojitos", "ganas"] })).status, 400);
  assert.deepEqual(await plain.seen(), theme);

  assert.equal((await mod.put({ color: "clasico", falling: ["fuego", "fuego"] })).status, 200);
  assert.deepEqual(await plain.seen(), { color: "clasico", falling: ["fuego"] });
  // Clásico y sin nada que caiga es no tener tema
  assert.equal((await mod.put({ color: "clasico", falling: [] })).status, 200);
  assert.equal(await plain.seen(), null);

  assert.equal((await owner.put(theme, "de-todos")).status, 403);
});
