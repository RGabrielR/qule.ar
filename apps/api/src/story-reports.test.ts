import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";
import sharp from "sharp";

const REPORT_DETAILS = "Contexto sintético para el reporte: qué pasó, dónde fue y cuándo. ".repeat(2);

test("reportar una historia: evidencia, panel y borrado", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-historias-reportes-"));
  process.env.DATA_DIR = dir;
  // Para que la prueba de verdad compruebe que la verificación de álbumes no aparece en historias.
  process.env.ALBUM_WATERMARK_KEY = Buffer.alloc(32, 7).toString("base64");
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { storyRoutes } = await import("./routes/stories.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { readImage } = await import("./storage.js");
  const app = new Hono().route("/", storyRoutes).route("/", socialRoutes).route("/", adminRoutes).route("/", (await import("./routes/me.js")).meRoutes);
  const { and, eq } = await import("drizzle-orm");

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
  const mod = await account("modera");
  await db.insert(schema.staffPermission).values([
    { userId: mod.id, permission: "reports" },
    { userId: mod.id, permission: "photoVerification" },
  ]);

  const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: "orange" } }).png().toBuffer();
  async function publish(who: { cookie: string }) {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(png)], "historia.png", { type: "image/png" }));
    const res = await app.request("/stories", { method: "POST", headers: { cookie: who.cookie }, body });
    assert.equal(res.status, 200);
    const { story } = await res.json() as { story: { id: string } };
    await db.update(schema.story).set({ explicitCheckedAt: new Date() }).where(eq(schema.story.id, story.id)); // ya revisada
    return story;
  }
  function report(who: { cookie: string }, storyId: string, authorId: string) {
    return app.request("/reports", {
      method: "POST",
      headers: { cookie: who.cookie, "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: authorId, reason: "acoso", details: REPORT_DETAILS, messageId: storyId, messageKind: "story",
      }),
    });
  }

  const betoStory = await publish(beto);
  const [stored] = await db.select({ key: schema.story.key }).from(schema.story).where(eq(schema.story.id, betoStory.id));
  assert.ok(stored);

  // La propia historia no se reporta, y una vencida tampoco.
  assert.equal((await report(beto, betoStory.id, beto.id)).status, 400);
  const expired = await publish(beto);
  await db.update(schema.story).set({ expiresAt: new Date(Date.now() - 1_000) }).where(eq(schema.story.id, expired.id));
  assert.equal((await report(ana, expired.id, beto.id)).status, 400);

  // Tampoco se reporta una historia de alguien que bloqueó a quien reporta.
  const blockedStory = await publish(beto);
  await db.insert(schema.block).values({ blockerId: ana.id, blockedId: beto.id });
  assert.equal((await report(ana, blockedStory.id, beto.id)).status, 400);
  await db.delete(schema.block).where(and(eq(schema.block.blockerId, ana.id), eq(schema.block.blockedId, beto.id)));

  // Un mensaje sin `messageId` no puede decir que es una historia.
  const incomplete = await app.request("/reports", {
    method: "POST",
    headers: { cookie: ana.cookie, "Content-Type": "application/json" },
    body: JSON.stringify({ userId: beto.id, reason: "acoso", details: REPORT_DETAILS, messageKind: "story" }),
  });
  assert.equal(incomplete.status, 400);

  // Reportar una historia ajena guarda el archivo como prueba.
  const created = await report(ana, betoStory.id, beto.id);
  assert.equal(created.status, 200);
  const [saved] = await db.select().from(schema.report)
    .where(and(eq(schema.report.messageId, betoStory.id), eq(schema.report.status, "open")));
  assert.ok(saved);
  assert.equal(saved.messageKind, "story");
  assert.deepEqual(saved.evidenceKeys, [stored.key]);
  assert.equal(saved.targetUserId, beto.id);

  // El panel la muestra como Historia, con su foto pixelada disponible.
  const listed = await app.request("/admin/reports", { headers: { cookie: mod.cookie } });
  assert.equal(listed.status, 200);
  const reports = await listed.json() as {
    id: string; subject: string; messageKind: string; photos: number; photoVerification: boolean;
    message: { body: string | null; photo: boolean; deleted: boolean } | null;
  }[];
  const shown = reports.find((r) => r.id === saved.id);
  assert.ok(shown);
  assert.equal(shown.subject, `s:${betoStory.id}`);
  assert.equal(shown.messageKind, "story");
  assert.equal(shown.message?.photo, true);
  assert.equal(shown.message?.deleted, false);
  assert.equal(shown.photos, 1);
  // La verificación con marca de álbum no aplica a historias.
  assert.equal(shown.photoVerification, false);
  const photo = await app.request(`/admin/reports/${saved.id}/photos/0?nivel=0`, { headers: { cookie: mod.cookie } });
  assert.equal(photo.status, 200);
  assert.equal(photo.headers.get("content-type"), "image/webp");

  // Borrar la historia cierra el reporte y deja el archivo como evidencia de la medida.
  assert.equal((await app.request(`/admin/reports/${saved.id}/delete-message`, { method: "POST", headers: { cookie: mod.cookie } })).status, 200);
  assert.equal((await db.select().from(schema.story).where(eq(schema.story.id, betoStory.id))).length, 0);
  const [closed] = await db.select().from(schema.report).where(eq(schema.report.id, saved.id));
  assert.equal(closed.status, "actioned");
  assert.equal(closed.resolution, "Historia borrada");
  assert.ok(await readImage(stored.key));
  // Moderación puede abrir esa prueba: la foto sale en JPEG, como se guardó, y su miniatura en WebP
  for (const [query, type] of [["", "image/jpeg"], ["?s=thumb", "image/webp"]]) {
    const file = await app.request(`/files/${stored.key}${query}`, { headers: { cookie: mod.cookie } });
    assert.equal(file.status, 200);
    assert.equal(file.headers.get("content-type"), type);
  }
  assert.equal((await app.request(`/files/${stored.key}`, { headers: { cookie: ana.cookie } })).status, 404);

  // Ya no aparece en el feed.
  const feed = await app.request("/stories", { headers: { cookie: ana.cookie } });
  assert.equal(feed.status, 200);
  const body = await feed.json() as { people: { id: string; stories: { id: string }[] }[] };
  assert.equal(body.people.some((p) => p.id === beto.id && p.stories.some((s) => s.id === betoStory.id)), false);
});
