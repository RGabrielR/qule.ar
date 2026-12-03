import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";

test("Mis grupos: orden por último mensaje y grupos sin leer", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-no-leidos-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const app = new Hono().route("/", groupRoutes);

  async function account(name: string) {
    const credentials = { email: name + "@example.com", password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    return { id: user.id, cookie };
  }

  const ana = await account("ana");
  const beto = await account("beto");
  await db.insert(schema.group).values([
    { id: "general", name: "General", isGeneral: true },
    { id: "alfa", name: "Alfa" },
    { id: "zulu", name: "Zulu" },
  ]);
  for (const groupId of ["general", "alfa", "zulu"]) {
    await db.insert(schema.groupMember).values([{ groupId, userId: ana.id }, { groupId, userId: beto.id }]);
  }
  type Mine = { id: string; unread: boolean; lastMessageAt: string | null };
  const mine = async (cookie: string) => (await (await app.request("/groups", { headers: { cookie } })).json()) as Mine[];
  const post = (groupId: string, cookie: string, body: string) => app.request(`/groups/${groupId}/messages`, {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ body }),
  });

  assert.deepEqual((await mine(beto.cookie)).map((g) => g.id), ["general", "alfa", "zulu"]);

  assert.equal((await post("zulu", ana.cookie, "Hola")).status, 200);
  assert.equal((await post("general", ana.cookie, "Hola a todes")).status, 200);
  let list = await mine(beto.cookie);
  assert.deepEqual(list.map((g) => g.id), ["general", "zulu", "alfa"]);
  assert.deepEqual(list.map((g) => g.unread), [false, true, false], "el general nunca cuenta como no leído");
  // Quien escribió no lo ve como nuevo
  assert.equal((await mine(ana.cookie)).find((g) => g.id === "zulu")?.unread, false);
  const [general] = await db.select().from(schema.group).where(eq(schema.group.id, "general"));
  assert.equal(general.lastMessageAt, null, "el general no se toca al publicar");

  assert.equal((await app.request("/groups/zulu/read", { method: "PUT", headers: { cookie: beto.cookie } })).status, 204);
  list = await mine(beto.cookie);
  assert.equal(list.find((g) => g.id === "zulu")?.unread, false);
  assert.deepEqual(list.map((g) => g.id), ["general", "zulu", "alfa"], "leer no cambia el orden");
});
