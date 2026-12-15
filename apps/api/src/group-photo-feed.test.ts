import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";

test("las fotos de un grupo se recorren en orden, solo las de ese grupo y con las reglas de siempre", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-visor-grupo-"));
  process.env.DATA_DIR = dir;
  process.env.GROUP_PHOTO_PILOT_IDS = "piloto,otro";
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { eq } = await import("drizzle-orm");
  const app = new Hono().route("/", groupRoutes);

  async function account(name: string) {
    const credentials = { email: `${name}@example.test`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, user.id));
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    return { id: user.id, cookie: login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ") };
  }
  const [ana, beto, suspendida, bloqueada, fuera] = await Promise.all(["ana", "beto", "susi", "blas", "fuera"].map(account));
  await db.insert(schema.group).values([{ id: "piloto", name: "Piloto" }, { id: "otro", name: "Otro" }, { id: "sin", name: "Sin piloto" }]);
  await db.insert(schema.groupMember).values([
    ...[ana, beto, suspendida, bloqueada].map(({ id }) => ({ groupId: "piloto", userId: id })),
    { groupId: "otro", userId: ana.id }, { groupId: "sin", userId: ana.id },
  ]);
  const base = Date.now() - 86_400_000;
  const photo = (id: string, minute: number, userId = beto.id, extra: Partial<typeof schema.groupMessage.$inferInsert> = {}) =>
    ({ id, groupId: "piloto", userId, body: "", photoKey: `clave-${id}`, status: "published", scheduledAt: new Date(base + minute * 60_000), ...extra });
  const name = (i: number) => `f${String(i).padStart(2, "0")}`;
  await db.insert(schema.groupMessage).values([
    // 50 fotos, de a dos en el mismo instante: el id desempata
    ...Array.from({ length: 50 }, (_, i) => photo(name(i), Math.floor(i / 2))),
    photo("texto", 100, beto.id, { photoKey: null, body: "hola" }),
    photo("oculta", 101, beto.id, { photoHiddenAt: new Date() }),
    photo("encola", 102, beto.id, { status: "queued" }),
    photo("suspendida", 103, suspendida.id), photo("bloqueada", 104, bloqueada.id),
    photo("ajena", 105, ana.id, { groupId: "otro" }),
  ]);
  await db.update(schema.profile).set({ suspendedAt: new Date() }).where(eq(schema.profile.userId, suspendida.id));
  await db.insert(schema.block).values({ blockerId: bloqueada.id, blockedId: ana.id });

  const raw = (query: string, cookie = ana.cookie, group = "piloto") => app.request(`/groups/${group}/photos${query}`, { headers: { cookie } });
  async function get(query: string) {
    const res = await raw(query);
    assert.equal(res.status, 200);
    const page = await res.json() as { photos: { id: string; groupId: string }[]; hasOlder: boolean; hasNewer: boolean };
    return { ids: page.photos.map((p) => p.id), hasOlder: page.hasOlder, hasNewer: page.hasNewer };
  }
  const desc = (from: number, to: number) => Array.from({ length: from - to + 1 }, (_, i) => name(from - i));

  // Las últimas, y para abajo hasta el final, sin repetir ni saltear
  assert.deepEqual(await get(""), { ids: desc(49, 30), hasOlder: true, hasNewer: false });
  assert.deepEqual(await get("?before=f30"), { ids: desc(29, 10), hasOlder: true, hasNewer: false });
  assert.deepEqual(await get("?before=f10"), { ids: desc(9, 0), hasOlder: false, hasNewer: false });
  // Desde una del medio, con las de los dos lados
  assert.deepEqual(await get("?around=f25"), { ids: desc(45, 5), hasOlder: true, hasNewer: true });
  assert.deepEqual(await get("?after=f45"), { ids: desc(49, 46), hasOlder: false, hasNewer: false });
  // Una foto oculta sirve para ubicarse, pero no aparece
  assert.deepEqual(await get("?around=oculta"), { ids: desc(49, 30), hasOlder: true, hasNewer: false });

  // Solo las de este grupo
  assert.deepEqual((await (await raw("", ana.cookie, "otro")).json()).photos.map((p: { id: string }) => p.id), ["ajena"]);
  assert.equal((await raw("?around=ajena")).status, 404);
  // Quien no está en el grupo no ve nada, y fuera del piloto no existe
  assert.equal((await raw("", fuera.cookie)).status, 404);
  assert.equal((await raw("", ana.cookie, "sin")).status, 404);
  assert.equal((await raw("", "")).status, 401);
});
