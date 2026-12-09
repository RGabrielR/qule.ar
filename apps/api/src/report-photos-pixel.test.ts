import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";
import sharp from "sharp";

const REPORT_DETAILS = "Contexto sintético para el reporte: qué pasó, dónde fue y cuándo. ".repeat(2);

test("moderación ve las fotos reportadas pixeladas, la nítida queda en el Registro y las de menores no se muestran", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-fotos-pixeladas-"));
  process.env.DATA_DIR = dir;
  process.env.GROUP_PHOTO_PILOT_IDS = "piloto";
  process.env.ADMIN_EMAILS = "equipo@example.test";
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { grant } = await import("./staff.js");
  const app = new Hono().route("/", groupRoutes).route("/", socialRoutes).route("/", adminRoutes);
  const { and, eq } = await import("drizzle-orm");

  async function account(name: string) {
    const credentials = { email: `${name}@example.test`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    await db.update(schema.user).set({ emailVerified: true, createdAt: new Date(Date.now() - 3 * 86_400_000) })
      .where(eq(schema.user.id, user.id));
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    return { id: user.id, cookie: login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ") };
  }
  const [sender, a, b, staff, mod, nobody] = await Promise.all(["autor", "ana", "bea", "equipo", "modera", "nadie"].map(account));
  await grant(mod.id, ["reports"], staff.id);
  await db.insert(schema.group).values({ id: "piloto", name: "Piloto" });
  await db.insert(schema.groupMember).values([
    { groupId: "piloto", userId: sender.id, role: "owner" },
    { groupId: "piloto", userId: a.id }, { groupId: "piloto", userId: b.id },
  ]);

  // Mitad roja y mitad azul, de 64 px: pixelada pierde detalle, nítida queda como era
  const png = await sharp({ create: { width: 64, height: 64, channels: 3, background: "red" } })
    .composite([{ input: await sharp({ create: { width: 32, height: 64, channels: 3, background: "blue" } }).png().toBuffer(), left: 32, top: 0 }])
    .png().toBuffer();
  async function publish() {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(png)], "prueba.png", { type: "image/png" }));
    const r = await app.request("/groups/piloto/messages/photo", { method: "POST", headers: { cookie: sender.cookie }, body });
    assert.equal(r.status, 200);
    return (await r.json()).message.id as string;
  }
  async function flag(messageId: string, cookie: string, reason: string) {
    const r = await app.request("/reports", {
      method: "POST", headers: { cookie, "Content-Type": "application/json" },
      body: JSON.stringify({ userId: sender.id, reason, details: REPORT_DETAILS, messageId, messageKind: "group" }),
    });
    assert.equal(r.status, 200);
    const [row] = await db.select({ id: schema.report.id }).from(schema.report)
      .where(and(eq(schema.report.messageId, messageId), eq(schema.report.reason, reason))).limit(1);
    return row.id;
  }
  const photo = (id: string, level: number, cookie = mod.cookie) =>
    app.request(`/admin/reports/${id}/photos/0?nivel=${level}`, { headers: { cookie } });
  const viewedClear = async (id: string) => (await db.select().from(schema.modAction)
    .where(and(eq(schema.modAction.targetId, id), eq(schema.modAction.action, "Vio sin pixelar una foto de un reporte")))).length;

  const reported = await flag(await publish(), a.cookie, "acoso");
  const list = await (await app.request("/admin/reports", { headers: { cookie: mod.cookie } })).json() as { id: string; photos: number }[];
  assert.equal(list.find((r) => r.id === reported)?.photos, 1);

  // Sin el permiso Reportes, nada
  assert.equal((await photo(reported, 0, nobody.cookie)).status, 403);

  // Nivel 0: muy pixelada, agrandada sin suavizar, y sin guardarse en el navegador
  const first = await photo(reported, 0);
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("Cache-Control"), "no-store");
  const pixel = await sharp(Buffer.from(await first.arrayBuffer())).metadata();
  assert.equal(pixel.width, 480);
  assert.equal(await viewedClear(reported), 0);

  // El último nivel es la foto nítida (sin agrandar) y queda en el Registro
  const clear = await photo(reported, 3);
  assert.equal(clear.status, 200);
  assert.equal((await sharp(Buffer.from(await clear.arrayBuffer())).metadata()).width, 64);
  assert.equal(await viewedClear(reported), 1);

  // Reporte por menores: no se muestra ni pixelada
  const reportedTwice = await publish();
  for (const [reason, cookie] of [["menor de edad", b.cookie], ["abuso o explotación de menores", a.cookie]]) {
    const minor = await flag(reportedTwice, cookie, reason);
    assert.equal((await photo(minor, 0)).status, 403);
    const again = await (await app.request("/admin/reports", { headers: { cookie: mod.cookie } })).json() as { id: string; photos: number }[];
    assert.equal(again.find((r) => r.id === minor)?.photos, 0);
  }
});
