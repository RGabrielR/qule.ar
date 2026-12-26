import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, open, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { ZodError } from "zod";
import type { AppEnv } from "./lib.js";

/** Datos que se conservan por un posible delito, aunque se borre la cuenta (ver legalHold.ts). */
test("conservar datos por un posible delito", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-conservar-"));
  const origin = "http://localhost:3001";
  process.env.DATABASE_URL = "";
  process.env.DATA_DIR = dataDir;
  process.env.DATA_KEY = randomBytes(32).toString("base64");
  process.env.NODE_ENV = "test";
  process.env.APP_URL = origin;
  process.env.SMTP_URL = "";
  process.env.BETTER_AUTH_SECRET = "clave-local-de-pruebas-de-conservar-qule";
  process.env.ADMIN_USER_IDS = "";
  let close: (() => Promise<void>) | undefined;
  t.after(async () => {
    try { await close?.(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });

  t.mock.method(console, "log", () => {});
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  close = closeDb;
  await runMigrations();
  const { eq, sql } = await import("drizzle-orm");
  const { env } = await import("./env.js");
  const { auth } = await import("./auth.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { meRoutes } = await import("./routes/me.js");
  const { saveImage, readImage } = await import("./storage.js");
  const { dropLiftedHolds, heldData, purgeExpiredHolds } = await import("./legalHold.js");
  const { deleteAccount } = await import("./deleteAccount.js");
  const { releaseEvidence } = await import("./moderation.js");
  const { default: sharp } = await import("sharp");
  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", adminRoutes);
  app.route("/api", meRoutes);
  app.onError((e, c) => (e instanceof HTTPException ? c.json({ error: e.message }, e.status) : e instanceof ZodError ? c.json({ error: "Datos inválidos" }, 400) : c.json({ error: String(e) }, 500)));

  type Account = { id: string; cookie: string };
  const request = (url: string, who: Account, method = "GET", body?: unknown) => app.request(new URL(url, origin), {
    method, headers: { origin, cookie: who.cookie, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let n = 0;
  async function account(name: string): Promise<Account> {
    const res = await app.request(new URL("/api/auth/sign-up/email", origin), {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name, email: `cuenta${++n}@example.test`, password: "una frase sintética de prueba" }),
    });
    assert.equal(res.status, 200);
    const { user } = await res.json() as { user: { id: string } };
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, cookie: res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ") };
  }
  const image = async () => saveImage(await sharp({ create: { width: 8, height: 8, channels: 3, background: "teal" } }).png().toBuffer());
  const there = async (key: string) => Boolean(await readImage(key).catch(() => null));
  async function talk(a: Account, b: Account, texts: [Account, string][], photoKey?: string) {
    const [userA, userB] = [a.id, b.id].sort() as [string, string];
    const conversationId = crypto.randomUUID();
    await db.insert(schema.conversation).values({ id: conversationId, userA, userB });
    for (const [i, [who, body]] of texts.entries()) {
      await db.insert(schema.directMessage).values({ id: crypto.randomUUID(), conversationId, senderId: who.id, body, createdAt: new Date(Date.now() - 60_000 + i * 1000) });
    }
    if (photoKey) await db.insert(schema.directMessage).values({ id: crypto.randomUUID(), conversationId, senderId: a.id, kind: "photo", photoKey });
  }
  const addPhoto = async (who: Account, isPrivate = false) => {
    const key = await image();
    await db.insert(schema.photo).values({ id: crypto.randomUUID(), userId: who.id, key, isPrivate });
    return key;
  };
  const holdsOf = (userId: string) => db.select().from(schema.legalHold).where(eq(schema.legalHold.userId, userId));
  const report = async (id: string, reporter: Account, target: Account, reason: string, status = "open") => {
    await db.insert(schema.report).values({ id, reporterId: reporter.id, targetUserId: target.id, reason, status });
  };

  const gabi = await account("Gabi");
  const juan = await account("Juan");
  const ana = await account("Ana");
  const otra = await account("Otra");
  env.ADMIN_USER_IDS.push(gabi.id);
  await db.insert(schema.staffPermission).values(["reports", "sanctions"].map((permission) => ({ userId: juan.id, permission })));

  await t.test("sin un reporte urgente no se conserva nada", async () => {
    const tito = await account("Tito");
    const key = await addPhoto(tito);
    await talk(tito, ana, [[tito, "hola"]]);
    await report("r-spam", ana, tito, "spam o estafa", "actioned");
    await report("r-descartado", ana, tito, "amenazas o violencia", "dismissed");
    assert.equal((await request("/api/me", tito, "DELETE")).status, 200);
    assert.equal((await holdsOf(tito.id)).length, 0);
    assert.equal(await there(key), false);
  });

  await t.test("con una amenaza reportada se conserva lo necesario, cifrado, y se borra al descartar", async () => {
    const lucho = await account("Lucho");
    const pic = await addPhoto(lucho);
    const secret = await addPhoto(lucho, true);
    await talk(lucho, ana, [[lucho, "te voy a encontrar"], [ana, "dejame en paz"]]);
    await talk(lucho, otra, [[lucho, "charla ajena"]]);
    await report("r-amenaza", ana, lucho, "amenazas o violencia");
    assert.equal((await request("/api/me", lucho, "DELETE")).status, 200);
    assert.equal((await db.select().from(schema.user).where(eq(schema.user.id, lucho.id))).length, 0);

    const [hold] = await holdsOf(lucho.id);
    assert.ok(hold?.accountDeletedAt);
    assert.equal(hold.source, "report");
    assert.equal(hold.expiresAt.getUTCFullYear(), new Date().getUTCFullYear() + 3);
    const [copy] = heldData(hold.data).copies;
    assert.match(String(copy!.account.email), /@example\.test$/);
    assert.equal(copy!.account.birthdate, "1990-01-01");
    assert.ok(copy!.sessions.length > 0);
    assert.deepEqual(copy!.conversations.map((c) => c.messages.map((m) => m.body)), [["te voy a encontrar", "dejame en paz"]]);
    // Ni la ubicación, ni la salud, ni la contraseña, ni las charlas con otras personas
    assert.doesNotMatch(hold.data, /charla ajena|lat"|lng"|hiv|cell|password|token/i);
    const raw = JSON.stringify((await db.execute(sql`select * from legal_hold`) as unknown as { rows: unknown[] }).rows);
    assert.doesNotMatch(raw, /Lucho|example\.test|encontrar|amenazas/);
    assert.deepEqual([await there(pic), await there(secret)], [true, true]);

    await releaseEvidence(["r-amenaza"]);
    assert.equal((await holdsOf(lucho.id)).length, 0);
    assert.deepEqual([await there(pic), await there(secret)], [false, false]);
  });

  await t.test("con dos reportes, al descartar uno queda solo lo del otro", async () => {
    const pepe = await account("Pepe");
    await talk(pepe, ana, [[pepe, "para ana"]]);
    await talk(pepe, otra, [[pepe, "para otra"]]);
    await report("r-uno", ana, pepe, "amenazas o violencia");
    await report("r-dos", otra, pepe, "amenazas o violencia", "actioned");
    assert.equal((await request("/api/me", pepe, "DELETE")).status, 200);
    await releaseEvidence(["r-uno"]);
    const [hold] = await holdsOf(pepe.id);
    assert.deepEqual(hold!.reportIds, ["r-dos"]);
    assert.doesNotMatch(hold!.data, /para ana/);
    assert.match(hold!.data, /para otra/);
  });

  await t.test("al suspender por algo urgente se guarda la IP antes de cerrar las sesiones, y se borra si la cuenta vuelve", async () => {
    const suspend = (who: Account) => request(`/api/admin/users/${who.id}/suspend`, juan, "POST", { reason: "motivo de prueba" });
    const [nico, rama, spam] = [await account("Nico"), await account("Rama"), await account("Spam")];
    for (const who of [nico, rama, spam]) await db.update(schema.session).set({ ipAddress: "192.0.2.7", userAgent: "Navegador de prueba" }).where(eq(schema.session.userId, who.id));
    await talk(nico, ana, [[nico, "te voy a buscar"]]);
    await report("r-nico", ana, nico, "amenazas o violencia");
    await report("r-rama", ana, rama, "amenazas o violencia");
    await report("r-spam2", ana, spam, "spam o estafa");
    for (const who of [nico, rama, spam]) assert.equal((await suspend(who)).status, 200);
    assert.equal((await holdsOf(spam.id)).length, 0, "sin un reporte urgente, nada");

    const [held] = await holdsOf(nico.id);
    assert.equal(held!.accountDeletedAt, null);
    const [copy] = heldData(held!.data).copies;
    assert.deepEqual(copy!.sessions.map((s) => [s.ip, s.userAgent]), [["192.0.2.7", "Navegador de prueba"]]);
    assert.deepEqual(copy!.conversations, []);

    // Rama vuelve: su copia se borra. La de Nico, que sigue suspendida, queda
    assert.equal((await request(`/api/admin/users/${rama.id}/unsuspend`, juan, "POST")).status, 200);
    assert.equal(await dropLiftedHolds(), 1);
    assert.equal((await holdsOf(rama.id)).length, 0);

    // Al borrarse la cuenta, el mismo caso suma la charla y no pierde la IP
    await deleteAccount(nico.id);
    const after = await holdsOf(nico.id);
    assert.equal(after.length, 1);
    assert.ok(after[0]!.accountDeletedAt);
    const { copies } = heldData(after[0]!.data);
    assert.deepEqual(copies.map((c) => [c.sessions.length, c.conversations.length]), [[1, 0], [0, 1]]);
    assert.equal(await dropLiftedHolds(), 0, "la cuenta borrada no cuenta como reactivada");
    await releaseEvidence(["r-nico"]);
    assert.equal((await holdsOf(nico.id)).length, 0);
  });

  await t.test("a mano: solo la administración general, sin mostrar los datos, y sigue al borrarse la cuenta", async () => {
    const beto = await account("Beto");
    const pic = await addPhoto(beto);
    const album = await addPhoto(beto, true);
    const sent = await image();
    await talk(beto, ana, [[beto, "nos vemos a las diez"]], sent);
    const body = { userId: beto.id, withId: ana.id, reason: "Avisaron por mail de un hecho grave" };
    for (const who of [juan, ana]) {
      assert.equal((await request("/api/admin/holds", who, "POST", body)).status, 403);
      assert.equal((await request("/api/admin/holds", who)).status, 403);
    }
    assert.equal((await request("/api/admin/holds", gabi, "POST", { ...body, reason: "corto" })).status, 400);
    assert.equal((await request("/api/admin/holds", gabi, "POST", { ...body, withId: otra.id })).status, 404);
    assert.equal((await request("/api/admin/holds", gabi, "POST", { ...body, withId: beto.id })).status, 400);
    assert.equal((await request("/api/admin/holds", gabi, "POST", { ...body, userId: "no-existe" })).status, 404);
    const created = await request("/api/admin/holds", gabi, "POST", body);
    assert.equal(created.status, 200);
    const { id } = await created.json() as { id: string };

    const list = await request("/api/admin/holds", gabi);
    assert.equal(list.headers.get("cache-control"), "no-store");
    const text = await list.text();
    assert.match(text, /hecho grave/);
    assert.doesNotMatch(text, /example\.test|nos vemos/);

    assert.equal((await request("/api/me", beto, "DELETE")).status, 200);
    const [hold] = await holdsOf(beto.id);
    assert.ok(hold!.accountDeletedAt);
    assert.equal(heldData(hold!.data).copies.length, 2);
    assert.deepEqual([await there(pic), await there(sent), await there(album)], [true, true, false]);

    const before = hold!.expiresAt.getUTCFullYear();
    assert.equal((await request(`/api/admin/holds/${id}/extend`, gabi, "POST")).status, 200);
    assert.equal((await holdsOf(beto.id))[0]!.expiresAt.getUTCFullYear(), before + 1);
    assert.equal((await request(`/api/admin/holds/${id}/release`, juan, "POST")).status, 403);
    assert.equal((await request(`/api/admin/holds/${id}/release`, gabi, "POST")).status, 200);
    assert.equal((await holdsOf(beto.id)).length, 0);
    assert.deepEqual([await there(pic), await there(sent)], [false, false]);
    const log = (await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, beto.id))).map((r) => r.action);
    assert.equal(log.length, 3);
  });

  await t.test("dejar de conservar no borra las fotos de una cuenta que sigue abierta", async () => {
    const ciro = await account("Ciro");
    const pic = await addPhoto(ciro);
    const { id } = await (await request("/api/admin/holds", gabi, "POST", { userId: ciro.id, reason: "Un motivo de prueba" })).json() as { id: string };
    assert.equal((await request(`/api/admin/holds/${id}/release`, gabi, "POST")).status, 200);
    assert.equal(await there(pic), true);
  });

  await t.test("al vencer se borra todo, también la prueba del reporte", async () => {
    const dani = await account("Dani");
    const pic = await addPhoto(dani);
    await report("r-viejo", ana, dani, "amenazas o violencia", "actioned");
    assert.equal((await request("/api/me", dani, "DELETE")).status, 200);
    assert.equal(await purgeExpiredHolds(), 0);
    const [hold] = await holdsOf(dani.id);
    assert.equal((await request(`/api/admin/holds/${hold!.id}/release`, gabi, "POST")).status, 404); // depende del reporte
    await db.update(schema.legalHold).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.legalHold.id, hold!.id));
    assert.equal(await purgeExpiredHolds(), 1);
    assert.equal((await holdsOf(dani.id)).length, 0);
    assert.equal(await there(pic), false);
  });

  await t.test("se saca desde el servidor, en una carpeta que solo lee quien lo corre", async () => {
    const eli = await account("Eli");
    await addPhoto(eli);
    await talk(eli, ana, [[eli, "un mensaje de prueba"]]);
    await report("r-export", ana, eli, "amenazas o violencia");
    assert.equal((await request("/api/me", eli, "DELETE")).status, 200);
    const [hold] = await holdsOf(eli.id);
    await closeDb(); // PGlite admite un solo proceso a la vez
    close = undefined;
    const out = path.join(dataDir, "caso");
    const run = () => promisify(execFile)(process.execPath, ["--import", "tsx", path.join(import.meta.dirname, "legal-hold-export.ts"), hold!.id, out], { env: process.env });
    await run();
    assert.equal((await stat(out)).mode & 0o777, 0o700);
    const file = await open(path.join(out, "datos.json"));
    assert.equal((await file.stat()).mode & 0o777, 0o600);
    const text = await file.readFile("utf8");
    await file.close();
    const data = JSON.parse(text) as { copias: unknown[]; reportes: { evidenceKeys: string[] }[]; archivosQueFaltan: string[] };
    assert.match(JSON.stringify(data.copias), /un mensaje de prueba/);
    assert.deepEqual(data.archivosQueFaltan, []);
    assert.equal((await sharp(path.join(out, data.reportes[0]!.evidenceKeys[0]!)).metadata()).format, "webp");
    await assert.rejects(run()); // no pisa una carpeta que ya existe
  });
});
