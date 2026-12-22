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
  })));

  const seen: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 10; page += 1) {
    const res: Response = await app.request(`/api/stories${cursor ? `?before=${encodeURIComponent(cursor)}` : ""}`, { headers: { cookie } });
    assert.equal(res.status, 200, `página ${page + 1}`);
    const data = await res.json() as { people: { id: string }[]; nextCursor: string | null };
    seen.push(...data.people.map((p) => p.id));
    cursor = data.nextCursor;
    if (!cursor) break;
  }
  assert.equal(new Set(seen).size, seen.length, "no se repite nadie");
  assert.deepEqual([...seen].sort(), ids, "están todas");
});
