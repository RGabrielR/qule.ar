import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";
import sharp from "sharp";

test("historias: feed, permisos, vencimiento, cupo y borrado", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-historias-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { storyRoutes } = await import("./routes/stories.js");
  const { sweepExpiredStories } = await import("./stories.js");
  const { readImage } = await import("./storage.js");
  const app = new Hono().route("/api", storyRoutes);
  const { eq } = await import("drizzle-orm");
  const { checkNext, pendingCount } = await import("./explicit/queue.js");
  const clean = async () => ({ score: 0, label: null });

  const DAY = 24 * 3_600_000;
  async function account(name: string) {
    const credentials = { email: `${name}@example.test`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    await db.update(schema.user).set({ emailVerified: true, createdAt: new Date(Date.now() - 3 * DAY) })
      .where(eq(schema.user.id, user.id));
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    return { id: user.id, cookie: login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ") };
  }

  const ana = await account("ana");
  const beto = await account("beto");
  const cira = await account("cira");
  const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: "orange" } }).png().toBuffer();
  const uuid = () => crypto.randomUUID();

  function post(who: string, idem?: string) {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(png)], "historia.png", { type: "image/png" }));
    return app.request("/api/stories", {
      method: "POST",
      headers: { cookie: who, ...(idem ? { "Idempotency-Key": idem } : {}) },
      body,
    });
  }
  async function publish(who: string) {
    const res = await post(who);
    assert.equal(res.status, 200);
    const { story } = await res.json();
    while (await checkNext(clean)) { /* la revisa el modelo */ }
    return story as { id: string; url: string; thumb: string; createdAt: string; expiresAt: string };
  }
  async function feed(who: string) {
    const res = await app.request("/api/stories", { headers: { cookie: who } });
    assert.equal(res.status, 200);
    return res.json() as Promise<{ people: { id: string; mine?: boolean; stories: { id: string; explicit?: true; checking?: true }[] }[]; nextCursor: string | null }>;
  }

  const mine = async (who: string) => {
    const res = await app.request("/api/stories/mine", { headers: { cookie: who } });
    assert.equal(res.status, 200);
    return ((await res.json()) as { stories: { id: string; checking?: true }[] }).stories.map((s) => [s.id, s.checking]);
  };

  // ---- Sin sesión no se ve nada ----
  assert.equal((await app.request("/api/stories")).status, 401);
  assert.equal((await app.request("/api/stories/mine")).status, 401);

  // ---- Hasta que el modelo la revisa, la ve solo quien la publicó ----
  const waiting = (await (await post(ana.cookie)).json()).story as { id: string; url: string; thumb: string };
  assert.equal((await feed(ana.cookie)).people[0]?.stories[0]?.checking, true);
  assert.equal((await app.request(waiting.url, { headers: { cookie: ana.cookie } })).status, 200);
  assert.deepEqual(await mine(ana.cookie), [[waiting.id, true]]);
  assert.deepEqual(await mine(beto.cookie), [], "las de otra persona no vienen");
  assert.deepEqual((await feed(beto.cookie)).people, []);
  assert.equal((await app.request(waiting.url, { headers: { cookie: beto.cookie } })).status, 404);
  assert.equal((await app.request(waiting.thumb, { headers: { cookie: beto.cookie } })).status, 404);
  const reacting = await app.request(`/api/stories/${waiting.id}/reaction`, {
    method: "PUT", headers: { cookie: beto.cookie, "content-type": "application/json" }, body: JSON.stringify({ kind: "fuego" }),
  });
  assert.equal(reacting.status, 404);
  // Con una ya publicada, la que está en revisión tampoco se cuela en el grupo de su autora
  assert.equal(await checkNext(clean), true);
  const other = (await (await post(ana.cookie)).json()).story as { id: string };
  assert.deepEqual((await feed(beto.cookie)).people[0]?.stories.map((s) => s.id), [waiting.id]);
  // Si el modelo falla con una foto, sale tapada para quien eligió taparlas
  const quiet = t.mock.method(console, "error", () => {});
  assert.equal(await checkNext(async () => { throw new Error("prueba"); }), true);
  quiet.mock.restore();
  assert.deepEqual((await feed(beto.cookie)).people[0]?.stories.map((s) => [s.id, s.explicit]), [[waiting.id, undefined], [other.id, true]]);
  assert.equal((await feed(ana.cookie)).people[0]?.stories.some((s) => s.checking), false);
  assert.deepEqual(await mine(ana.cookie), [[waiting.id, undefined], [other.id, undefined]]);
  for (const { id } of [waiting, other]) await app.request(`/api/stories/${id}`, { method: "DELETE", headers: { cookie: ana.cookie } });

  // ---- Publicar, ver lo propio primero y agrupar por persona ----
  const betoOne = await publish(beto.cookie);
  const betoTwo = await publish(beto.cookie);
  const anaOne = await publish(ana.cookie);
  assert.match(betoOne.url, new RegExp(`^/api/stories/${betoOne.id}/photo$`));
  assert.equal("key" in (betoOne as object), false);
  const ttl = new Date(betoOne.expiresAt).getTime() - new Date(betoOne.createdAt).getTime();
  assert.ok(Math.abs(ttl - 24 * 3_600_000) < 2_000);

  const firstFeed = await feed(ana.cookie);
  assert.equal(firstFeed.people[0]?.id, ana.id);
  assert.equal(firstFeed.people[0]?.mine, true);
  assert.deepEqual(firstFeed.people[0]?.stories.map((s) => s.id), [anaOne.id]);
  const betoGroup = firstFeed.people.find((p) => p.id === beto.id);
  assert.ok(betoGroup);
  assert.deepEqual(betoGroup.stories.map((s) => s.id), [betoOne.id, betoTwo.id]);
  assert.equal("key" in ((await feed(cira.cookie)).people[0] as object), false);

  // ---- La foto se sirve solo con sesión, sin caché y con miniatura ----
  const photo = await app.request(betoOne.url, { headers: { cookie: ana.cookie } });
  assert.equal(photo.status, 200);
  // Se guarda y sale en JPEG, y a otra persona le llega marcada. La miniatura es WebP
  assert.equal(photo.headers.get("content-type"), "image/jpeg");
  assert.equal((await sharp(Buffer.from(await photo.arrayBuffer())).metadata()).format, "jpeg");
  assert.match(photo.headers.get("cache-control") ?? "", /no-store/);
  const thumb = await app.request(betoOne.thumb, { headers: { cookie: ana.cookie } });
  assert.equal(thumb.status, 200);
  assert.equal(thumb.headers.get("content-type"), "image/webp");
  assert.equal((await app.request(betoOne.url)).status, 401);
  const own = await app.request(betoOne.url, { headers: { cookie: beto.cookie } });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get("content-type"), "image/jpeg");
  assert.equal((await sharp(Buffer.from(await own.arrayBuffer())).metadata()).format, "jpeg");

  // ---- Incógnito, suspensión y bloqueos quitan a la persona del feed y su foto deja de servirse ----
  const setProfile = (userId: string, values: Partial<typeof schema.profile.$inferInsert>) =>
    db.update(schema.profile).set(values).where(eq(schema.profile.userId, userId));
  await setProfile(beto.id, { incognito: true });
  assert.equal((await feed(ana.cookie)).people.some((p) => p.id === beto.id), false);
  assert.equal((await app.request(betoOne.url, { headers: { cookie: ana.cookie } })).status, 404);
  await setProfile(beto.id, { incognito: false });

  await setProfile(beto.id, { suspendedAt: new Date(), suspendReason: "prueba" });
  assert.equal((await feed(ana.cookie)).people.some((p) => p.id === beto.id), false);
  assert.equal((await app.request(betoOne.url, { headers: { cookie: ana.cookie } })).status, 404);
  await setProfile(beto.id, { suspendedAt: null, suspendReason: null });

  await db.insert(schema.block).values({ blockerId: ana.id, blockedId: beto.id });
  assert.equal((await feed(ana.cookie)).people.some((p) => p.id === beto.id), false);
  assert.equal((await app.request(betoOne.url, { headers: { cookie: ana.cookie } })).status, 404);
  await db.delete(schema.block).where(eq(schema.block.blockerId, ana.id));

  // ---- Ocultar y vencer: deja de mostrarse y de servirse ----
  await db.update(schema.story).set({ hiddenAt: new Date() }).where(eq(schema.story.id, betoOne.id));
  assert.equal((await app.request(betoOne.url, { headers: { cookie: ana.cookie } })).status, 404);
  assert.equal((await feed(ana.cookie)).people.find((p) => p.id === beto.id)?.stories.some((s) => s.id === betoOne.id), false);
  await db.update(schema.story).set({ hiddenAt: null }).where(eq(schema.story.id, betoOne.id));

  const [stored] = await db.select({ key: schema.story.key }).from(schema.story).where(eq(schema.story.id, betoOne.id));
  assert.ok(stored);
  await db.update(schema.story).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(schema.story.id, betoOne.id));
  assert.equal((await app.request(betoOne.url, { headers: { cookie: ana.cookie } })).status, 404);
  assert.equal((await feed(ana.cookie)).people.find((p) => p.id === beto.id)?.stories.some((s) => s.id === betoOne.id), false);

  // ---- El barrido borra la fila y el archivo de la historia vencida ----
  await sweepExpiredStories();
  assert.equal((await db.select().from(schema.story).where(eq(schema.story.id, betoOne.id))).length, 0);
  assert.equal(await readImage(stored.key), null);
  // En el disco tampoco: ni la foto ni su miniatura
  assert.match(stored.key, /\.jpg$/);
  const left = await readdir(join(dir, "uploads"), { recursive: true });
  assert.deepEqual(left.filter((name) => name.includes(stored.key)), []);

  // ---- Reintento idempotente: la misma clave no duplica ----
  const key = uuid();
  const first = await post(cira.cookie, key);
  assert.equal(first.status, 200);
  const firstBody = await first.json();
  const second = await post(cira.cookie, key);
  assert.equal(second.status, 200);
  const secondBody = await second.json();
  assert.equal(secondBody.story.id, firstBody.story.id);
  assert.equal((await db.select().from(schema.story).where(eq(schema.story.authorId, cira.id))).length, 1);

  // ---- Cupo de 10 historias activas ----
  const cupo = await account("cupo");
  await db.insert(schema.story).values(Array.from({ length: 10 }, (_, i) => ({
    id: `cupo-${i}`, authorId: cupo.id, key: `${String(i).padStart(8, "0")}-0000-0000-0000-000000000000.webp`,
    expiresAt: new Date(Date.now() + DAY),
  })));
  const full = await post(cupo.cookie);
  assert.equal(full.status, 429);
  await db.delete(schema.story).where(eq(schema.story.authorId, cupo.id));

  // ---- Borrar: solo la autora, y la foto deja de verse ----
  assert.equal((await app.request(`/api/stories/${betoTwo.id}`, { method: "DELETE", headers: { cookie: ana.cookie } })).status, 404);
  const removed = await app.request(`/api/stories/${betoTwo.id}`, { method: "DELETE", headers: { cookie: beto.cookie } });
  assert.equal(removed.status, 200);
  assert.equal((await app.request(betoTwo.url, { headers: { cookie: ana.cookie } })).status, 404);
  assert.equal((await feed(ana.cookie)).people.some((p) => p.id === beto.id), false);

  // ---- Un archivo que no es imagen no se guarda ----
  const bad = new FormData();
  bad.set("file", new File([new Uint8Array([1, 2, 3])], "no-es-foto.png", { type: "image/png" }));
  const badRes = await app.request("/api/stories", { method: "POST", headers: { cookie: cira.cookie }, body: bad });
  assert.equal(badRes.status, 400);
  assert.equal((await db.select().from(schema.story).where(eq(schema.story.authorId, cira.id))).length, 1);

  // ---- La cola de explícitas también revisa historias ----
  assert.equal(await pendingCount(), 1);
  while (await checkNext(async () => ({ score: 0.9, label: "prueba" }))) { /* revisa las historias vigentes */ }
  assert.equal(await pendingCount(), 0);
  const [ciraStory] = await db.select().from(schema.story).where(eq(schema.story.authorId, cira.id));
  assert.equal(ciraStory.explicit, true);
  const markedFeed = await feed(ana.cookie);
  assert.equal(markedFeed.people.find((p) => p.id === cira.id)?.stories[0]?.explicit, true);
});
