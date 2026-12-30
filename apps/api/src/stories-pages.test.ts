import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";

test("historias: el feed pagina a todas las personas, sin saltear ni repetir", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-historias-paginas-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { storyRoutes } = await import("./routes/stories.js");
  const app = new Hono().route("/api", storyRoutes);

  const old = new Date(Date.now() - 3 * 86_400_000);
  const credentials = { email: "mira@example.test", password: "clave-para-pruebas" };
  const { user } = await auth.api.signUpEmail({ body: { ...credentials, name: "mira" } });
  await db.insert(schema.profile).values({ userId: user.id, displayName: "mira", birthdate: "1990-01-01" });
  await db.update(schema.user).set({ emailVerified: true, createdAt: old }).where(eq(schema.user.id, user.id));
  const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
  const cookie = login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ");

  const ids = Array.from({ length: 65 }, (_, i) => `autora-${String(i).padStart(2, "0")}`);
  await db.insert(schema.user).values(ids.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true, createdAt: old, updatedAt: old })));
  await db.insert(schema.profile).values(ids.map((id) => ({ userId: id, displayName: id, birthdate: "1990-01-01" })));
  const base = Date.now() - 3_600_000;
  // De a dos con la misma hora: el corte de página puede caer justo entre dos iguales
  await db.insert(schema.story).values(ids.map((id, i) => ({
    id: `historia-${id}`, authorId: id, key: `${id}.webp`,
    createdAt: new Date(base - Math.floor((i + 1) / 2) * 1000), expiresAt: new Date(Date.now() + 3_600_000),
    explicitCheckedAt: new Date(),
  })));

  const seen: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 10; page += 1) {
    const res: Response = await app.request(`/api/stories${cursor ? `?after=${encodeURIComponent(cursor)}` : ""}`, { headers: { cookie } });
    assert.equal(res.status, 200, `página ${page + 1}`);
    const data = await res.json() as { people: { id: string }[]; nextCursor: string | null };
    seen.push(...data.people.map((p) => p.id));
    cursor = data.nextCursor;
    if (!cursor) break;
  }
  assert.equal(new Set(seen).size, seen.length, "no se repite nadie");
  assert.deepEqual([...seen].sort(), ids, "están todas");

  // ---- Primero las cercanas. Quien escondió la distancia o no tiene ubicación, al final ----
  type Feed = { people: { id: string }[]; nextCursor: string | null };
  const feed = async (query = "") => {
    const res = await app.request(`/api/stories${query}`, { headers: { cookie } });
    assert.equal(res.status, 200);
    return await res.json() as Feed;
  };
  const place = (id: string, cellLat: number, extra: Partial<typeof schema.profile.$inferInsert> = {}) =>
    db.update(schema.profile).set({ cellLat, cellLng: -58.4, ...extra }).where(eq(schema.profile.userId, id));
  await place(user.id, -34.6);
  await place("autora-60", -34.601);
  await place("autora-50", -34.7);
  await place("autora-40", -31.4);
  await place("autora-30", -34.6, { showDistance: false });
  const near = await feed();
  assert.deepEqual(near.people.slice(0, 4).map((p) => p.id), ["autora-60", "autora-50", "autora-40", "autora-00"]);
  assert.ok(!near.people.some((p) => p.id === "autora-30"), "la distancia escondida no se usa para ordenar");
  assert.match(near.nextCursor!, /^19_autora-\d\d$/, "el cursor no lleva la distancia");

  // Una ubicación vieja no se usa (siguió entrando y no se actualizó), como en Gente. Al actualizarla, vuelve
  await place("autora-60", -34.601, { locationUpdatedAt: new Date(Date.now() - 13 * 3_600_000), lastSeenAt: new Date() });
  assert.deepEqual((await feed()).people.slice(0, 3).map((p) => p.id), ["autora-50", "autora-40", "autora-00"]);
  await place("autora-60", -34.601, { locationUpdatedAt: new Date() });
  assert.equal((await feed()).people[0]!.id, "autora-60");

  // Si yo escondo la mía, tampoco se usan las de las demás
  await place(user.id, -34.6, { showDistance: false });
  assert.deepEqual((await feed()).people.slice(0, 2).map((p) => p.id), seen.slice(0, 2));
  await place(user.id, -34.6, { showDistance: true });

  // Si la última persona mostrada ya no está, la página que sigue no saltea a nadie
  const expected = (await feed(`?after=${near.nextCursor}`)).people.map((p) => p.id);
  await db.delete(schema.story).where(eq(schema.story.authorId, near.people.at(-1)!.id));
  assert.deepEqual((await feed(`?after=${near.nextCursor}`)).people.map((p) => p.id), expected);
  assert.equal((await app.request("/api/stories?after=cualquiera", { headers: { cookie } })).status, 400);

  // Tiene un tope por minuto y por persona, como Gente. Lo que se repite solo mientras se revisa una foto no cuenta
  const statuses: number[] = [];
  for (let i = 0; i < 61; i += 1) statuses.push((await app.request("/api/stories", { headers: { cookie } })).status);
  assert.equal(statuses.at(-1), 429);
  assert.equal((await app.request("/api/stories/mine", { headers: { cookie } })).status, 200);
});
