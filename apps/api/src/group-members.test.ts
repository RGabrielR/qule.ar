import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

test("buscar por nombre entre los integrantes de un grupo", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-integrantes-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const app = new Hono().route("/", groupRoutes);
  app.onError((err, c) => c.text(err.message, err instanceof HTTPException ? err.status : 500));

  async function account(name: string) {
    const credentials = { email: `${name}@example.com`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    return { id: user.id, get: async (url: string) => app.request(url, { headers: { cookie } }) };
  }
  const owner = await account("Zulma");
  const outsider = await account("Afuera");

  // 60 personas que se llaman parecido, y alguien que entró último: sin buscar hay que tocar "Ver más" dos veces
  const people = [
    ...Array.from({ length: 60 }, (_, i) => ({ id: `p${String(i).padStart(2, "0")}`, name: `Persona ${i}` })),
    { id: "rocio", name: "La Rocío de Caseros" },
    { id: "bloqueada", name: "Rocio Bloqueada" },
    { id: "otro-grupo", name: "Rocio De Otro Grupo" },
  ];
  await db.insert(schema.user).values(people.map((p) => ({ id: p.id, name: p.name, email: `${p.id}@example.com` })));
  await db.insert(schema.profile).values(people.map((p) => ({ userId: p.id, displayName: p.name, birthdate: "1990-01-01" })));
  await db.insert(schema.group).values([{ id: "g", name: "Grupo grande" }, { id: "otro", name: "Otro grupo" }]);
  const start = Date.now() - 1_000_000;
  await db.insert(schema.groupMember).values([
    { groupId: "g", userId: owner.id, role: "owner", joinedAt: new Date(start) },
    ...people.filter((p) => p.id !== "otro-grupo").map((p, i) => ({ groupId: "g", userId: p.id, joinedAt: new Date(start + (i + 1) * 1000) })),
    { groupId: "otro", userId: "otro-grupo" },
  ]);
  await db.insert(schema.block).values({ blockerId: "bloqueada", blockedId: owner.id });

  type Page = { members: { id: string; role: string }[]; nextOffset: number | null };
  const search = async (query: string) => {
    const res = await owner.get(`/groups/g/members?${query}`);
    assert.equal(res.status, 200);
    return await res.json() as Page;
  };

  // Sin tildes ni mayúsculas, en cualquier parte del nombre, y solo de este grupo. A quien te bloqueó no se lo ve.
  assert.deepEqual(await search("q=ROCIO").then((p) => p.members.map((m) => m.id)), ["rocio"]);
  assert.deepEqual(await search("q=zul").then((p) => p.members), [{ ...(await search("")).members[0] }]);
  // Los comodines de la base se buscan tal cual
  assert.deepEqual(await search("q=%25"), { members: [], nextOffset: null });

  // De a 25, también al buscar
  const seen: string[] = [];
  let offset: number | null = 0;
  while (offset !== null) {
    const page: Page = await search(`q=persona&offset=${offset}`);
    assert.ok(page.members.length <= 25);
    seen.push(...page.members.map((m) => m.id));
    offset = page.nextOffset;
  }
  assert.equal(seen.length, 60);
  assert.equal(new Set(seen).size, 60);

  // Solo quien es parte del grupo, y en General no se busca
  assert.equal((await outsider.get("/groups/g/members?q=rocio")).status, 403);
  await db.update(schema.group).set({ isGeneral: true }).where(eq(schema.group.id, "g"));
  assert.equal((await owner.get("/groups/g/members?q=rocio")).status, 400);
});
