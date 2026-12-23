import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";
import sharp from "sharp";

const DETAILS = "Contexto sintético para el reporte: qué pasó, dónde fue y cuándo. ".repeat(2);

test("captura al reportar sin la marca invisible: quién la ve, qué queda anotado y cuándo se borra", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-captura-"));
  process.env.DATA_DIR = dir;
  process.env.ADMIN_EMAILS = "equipo@example.test";
  for (const key of ["DATABASE_URL", "SMTP_URL", "ALBUM_WATERMARK_KEY", "REPORT_CAPTURES"]) delete process.env[key];
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { delete process.env.REPORT_CAPTURES; await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { meRoutes } = await import("./routes/me.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { grant } = await import("./staff.js");
  const { getRawBlob } = await import("./storage.js");
  const { isEncryptedBlob } = await import("./fileCrypt.js");
  const { and, desc, eq } = await import("drizzle-orm");
  const app = new Hono().route("/", meRoutes).route("/", socialRoutes).route("/", adminRoutes);

  async function account(name: string) {
    const credentials = { email: `${name}@example.test`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    await db.update(schema.user).set({ emailVerified: true, createdAt: new Date(Date.now() - 3 * 86_400_000) })
      .where(eq(schema.user.id, user.id));
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    return { id: user.id, cookie: login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ") };
  }
  const [target, reporter, owner, reports, verifier] = await Promise.all(["reportada", "reporta", "equipo", "modera", "verifica"].map(account));
  await grant(reports.id, ["reports"], owner.id);
  await grant(verifier.id, ["reports", "photoVerification"], owner.id);

  const png = await sharp({ create: { width: 600, height: 1200, channels: 3, background: "red" } })
    .withExif({ IFD0: { Artist: "dato-privado" } }).png().toBuffer();
  const send = (who: { cookie: string }, fields: Record<string, string>, bytes: Uint8Array = png) => {
    const body = new FormData();
    for (const [key, value] of Object.entries({ userId: target.id, reason: "acoso", details: DETAILS, ...fields })) body.set(key, value);
    body.set("file", new File([new Uint8Array(bytes)], "captura.png", { type: "image/png" }));
    return app.request("/reports", { method: "POST", headers: { cookie: who.cookie }, body });
  };
  const latest = async () => (await db.select().from(schema.report).orderBy(desc(schema.report.createdAt)).limit(1))[0];
  const get = (path: string, who: { cookie: string }) => app.request(path, { headers: { cookie: who.cookie } });
  const view = (id: string, level: number, who: { cookie: string }) => get(`/admin/reports/${id}/capture?nivel=${level}`, who);
  const seen = async (id: string) => (await db.select().from(schema.modAction)
    .where(and(eq(schema.modAction.targetId, id), eq(schema.modAction.action, "Vio la captura adjunta a un reporte")))).length;
  const listed = async (who: { cookie: string }, id: string) =>
    (await (await get("/admin/reports", who)).json() as { id: string; capture: string | null }[]).find((r) => r.id === id)?.capture;

  // Prendido sin clave de marca invisible
  assert.equal((await (await app.request("/config")).json() as { reportCapture: boolean }).reportCapture, true);

  assert.equal((await send(reporter, {})).status, 200);
  const saved = await latest();
  assert.ok(saved.captureKey);
  const stored = await getRawBlob(saved.captureKey);
  assert.ok(stored && isEncryptedBlob(stored));

  // Con solo Reportes se sabe que está, pero no se abre; con Verificar fotos, sí
  assert.equal(await listed(reports, saved.id), "sin permiso");
  assert.equal(await listed(verifier, saved.id), "ver");
  for (const who of [reports, reporter, target]) assert.equal((await view(saved.id, 3, who)).status, 403);

  // Pixelada no queda en el Registro; nítida, sí. Nunca se guarda en el navegador ni lleva metadatos
  const blurred = await view(saved.id, 0, verifier);
  assert.equal(blurred.status, 200);
  assert.equal(blurred.headers.get("Cache-Control"), "no-store");
  assert.equal(await seen(saved.id), 0);
  const clear = await view(saved.id, 3, verifier);
  assert.equal(clear.headers.get("Cache-Control"), "no-store");
  const meta = await sharp(Buffer.from(await clear.arrayBuffer())).metadata();
  assert.deepEqual([meta.width, meta.height, meta.exif], [600, 1200, undefined]);
  assert.equal(await seen(saved.id), 1);

  // La verificación de la marca invisible sigue apagada
  assert.equal((await get(`/admin/reports/${saved.id}/photo-verification`, verifier)).status, 404);

  // Nadie del equipo abre la de un reporte propio ni la de uno sobre su cuenta
  assert.equal((await send(verifier, {})).status, 200);
  const own = await latest();
  assert.equal(await listed(verifier, own.id), "sin permiso");
  assert.equal((await view(own.id, 0, verifier)).status, 404);
  assert.equal((await send(reporter, { userId: verifier.id })).status, 200);
  assert.equal((await view((await latest()).id, 0, verifier)).status, 404);

  // Ni por menores, ni de una misma, ni un archivo que no es una imagen
  const before = (await db.select({ id: schema.report.id }).from(schema.report)).length;
  assert.equal((await send(reporter, { reason: "menor de edad" })).status, 400);
  assert.equal((await send(reporter, { userId: reporter.id })).status, 400);
  assert.equal((await send(reporter, {}, Buffer.from("no es una imagen"))).status, 400);
  assert.equal((await db.select({ id: schema.report.id }).from(schema.report)).length, before);

  // Al descartar se borra el archivo
  assert.equal((await app.request(`/admin/reports/${saved.id}/dismiss`, { method: "POST", headers: { cookie: reports.cookie } })).status, 200);
  assert.equal(await getRawBlob(saved.captureKey), null);
  assert.equal((await view(saved.id, 0, verifier)).status, 404);

  // Apagado desde el servidor: no se aceptan nuevas y las que estaban se siguen viendo
  process.env.REPORT_CAPTURES = "off";
  assert.equal((await (await app.request("/config")).json() as { reportCapture: boolean }).reportCapture, false);
  assert.equal((await send(reporter, {})).status, 400);
  assert.equal((await view(own.id, 0, owner)).status, 200);
});
