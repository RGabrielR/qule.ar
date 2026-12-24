import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import sharp from "sharp";
import { ZodError } from "zod";
import type { AppEnv } from "./lib.js";

/**
 * Verificar la edad con un documento: solo para quien está suspendido por parecer menor, solo lo ve quien tiene el
 * permiso y, ya revisado, la administración general. No sobrevive al arrepentimiento, al vencimiento ni al borrado de la cuenta.
 */
test("verificar la edad con un documento", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-edad-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, DATA_KEY: randomBytes(32).toString("base64"), NODE_ENV: "test", APP_URL: origin,
    SMTP_URL: "", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-verificar-edad",
  });
  let close: (() => Promise<void>) | undefined;
  t.after(async () => {
    try {
      await close?.();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  t.mock.method(console, "log", () => {});
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  close = closeDb;
  await runMigrations();
  const { eq } = await import("drizzle-orm");
  const { env } = await import("./env.js");
  const { auth } = await import("./auth.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { ageRoutes } = await import("./routes/ageDocument.js");
  const { limitApiBody } = await import("./requestBody.js");
  const { sweepAgeDocuments } = await import("./ageDocument.js");
  const { deleteAccount } = await import("./deleteAccount.js");
  const app = new Hono<AppEnv>();
  app.use("/api/*", limitApiBody);
  // Como en server.ts: lo que no pasa la validación es un 400
  app.onError((e, c) => e instanceof ZodError ? c.json({ error: "Datos inválidos" }, 400) : e instanceof HTTPException ? e.getResponse() : c.json({ error: String(e) }, 500));
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", adminRoutes);
  app.route("/api", ageRoutes);

  type Account = { id: string; name: string; cookie: string };
  const request = (url: string, account?: Account, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    headers.set("origin", origin);
    if (account) headers.set("cookie", account.cookie);
    return app.request(new URL(url, origin), { ...init, headers });
  };
  const json = (body: unknown): RequestInit => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const cookies = (res: Response) => res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ");
  const password = "una frase sintética de prueba";
  async function account(name: string): Promise<Account> {
    const res = await request("/api/auth/sign-up/email", undefined, json({ name, email: `${name.toLowerCase()}@example.test`, password }));
    assert.equal(res.status, 200);
    const { user } = await res.json() as { user: { id: string } };
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, name, cookie: cookies(res) };
  }
  const [mod, revisa, otra, gabi] = [await account("Mod"), await account("Revisa"), await account("Otra"), await account("Gabi")];
  env.ADMIN_USER_IDS.push(gabi.id);
  await db.insert(schema.staffPermission).values([
    { userId: mod.id, permission: "sanctions" }, { userId: mod.id, permission: "ageVerification" }, { userId: mod.id, permission: "reports" },
    { userId: revisa.id, permission: "ageVerification" }, { userId: otra.id, permission: "appeals" },
  ]);
  let n = 0;
  /** Suspende con un reporte por este motivo y vuelve a entrar: suspender cierra las sesiones. */
  async function suspended(name: string, reason: string | null = "menor de edad"): Promise<Account> {
    const a = await account(name);
    if (reason) await db.insert(schema.report).values({ id: `r${++n}`, reporterId: otra.id, targetUserId: a.id, reason });
    assert.equal((await request(`/api/admin/users/${a.id}/suspend`, mod, json({ reason: "Prueba" }))).status, 200);
    const login = await request("/api/auth/sign-in/email", undefined, json({ email: `${name.toLowerCase()}@example.test`, password }));
    return { ...a, cookie: cookies(login) };
  }
  const image = await sharp({ create: { width: 2400, height: 1500, channels: 3, background: { r: 119, g: 136, b: 153 } } })
    .withExif({ IFD0: { Artist: "alguien" } }).jpeg().toBuffer();
  const send = (a: Account, bytes: Uint8Array = image, type = "image/jpeg") => {
    const body = new FormData();
    body.append("file", new File([new Uint8Array(bytes)], "dni.jpg", { type }));
    return request("/api/appeal/age", a, { method: "POST", body });
  };
  type View = { status: string; attemptsLeft: number; response: string | null } | null;
  const viewOf = async (a: Account) => await (await request("/api/appeal/age", a)).json() as View;
  const files = () => readdir(path.join(dataDir, "uploads", "age-documents"));
  const rowOf = async (a: Account) => (await db.select().from(schema.ageDocument).where(eq(schema.ageDocument.userId, a.id)))[0];
  const decide = (id: string, by: Account, body: unknown) => request(`/api/admin/age/${id}/decide`, by, json(body));

  await t.test("solo se ofrece si la suspensión es por parecer menor, o si moderación la ofrece", async () => {
    assert.equal((await request("/api/appeal/age")).status, 401);
    assert.equal(await viewOf(otra), null, "sin suspensión no hay nada que verificar");
    assert.equal((await send(otra)).status, 400);
    const spam = await suspended("Spam", "venta o drogas");
    assert.equal(await viewOf(spam), null);
    assert.equal((await send(spam)).status, 400);
    assert.deepEqual(await files(), []);
    assert.equal((await request(`/api/admin/age/request/${spam.id}`, revisa, { method: "POST" })).status, 403);
    assert.equal((await request(`/api/admin/age/request/${spam.id}`, mod, { method: "POST" })).status, 200);
    assert.equal((await request(`/api/admin/age/request/${spam.id}`, mod, { method: "POST" })).status, 409);
    assert.equal((await viewOf(spam))?.status, "available");
    assert.equal((await request(`/api/admin/age/request/${otra.id}`, mod, { method: "POST" })).status, 409, "no está suspendida");
  });

  await t.test("la foto se guarda cifrada y sin metadatos, y solo la ve quien puede", async () => {
    const luz = await suspended("Luz");
    assert.deepEqual(await viewOf(luz), { status: "available", attemptsLeft: 3, response: null, submittedAt: null } as unknown as View);
    assert.equal((await send(luz, Buffer.from("no es una imagen"))).status, 400);
    assert.deepEqual(await files(), []);
    assert.equal((await send(luz)).status, 200);
    assert.equal((await send(luz)).status, 409, "una a la vez");
    assert.equal((await files()).length, 1);
    const row = await rowOf(luz);
    const { getRawBlob, readAgeDocument } = await import("./storage.js");
    const raw = await getRawBlob(row.fileKey!);
    await assert.rejects(sharp(raw!).metadata(), "en el disco no es una imagen legible");
    const meta = await sharp((await readAgeDocument(row.fileKey!))!).metadata();
    assert.equal(meta.exif, undefined);
    assert.equal(Math.max(meta.width, meta.height), 1600);

    for (const url of ["/api/admin/age", `/api/admin/age/${row.id}/photo`]) {
      assert.equal((await request(url, otra)).status, 403, "otro permiso no alcanza");
      assert.equal((await request(url, luz)).status, 403);
    }
    assert.equal((await decide(row.id, otra, { decision: "approve", lift: true })).status, 403);
    assert.equal((await request(`/api/admin/age/${row.id}/photo`, mod)).status, 403, "quien suspendió no la revisa si hay otra persona");
    const list = await (await request("/api/admin/age", revisa)).json() as { id: string; person: { name: string } }[];
    assert.deepEqual(list.map((i) => i.id), [row.id]);
    const photo = await request(`/api/admin/age/${row.id}/photo`, revisa);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get("cache-control"), "no-store");
    const seen = (await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, luz.id))).filter((a) => a.action.startsWith("Vio un documento"));
    assert.equal(seen.length, 1);
    assert.equal(seen[0].actorId, revisa.id);
    const stats = await (await request("/api/admin/stats", revisa)).json() as { openAgeDocuments: number };
    assert.equal(stats.openAgeDocuments, 1);

    // Rechazar guarda la foto y deja mandar otra, que la reemplaza
    assert.equal((await decide(row.id, revisa, { decision: "reject", response: "corto" })).status, 400);
    assert.equal((await decide(row.id, revisa, { decision: "reject", response: "No se lee la fecha de nacimiento." })).status, 200);
    const rejected = await files();
    assert.equal(rejected.length, 1);
    assert.equal(await sweepAgeDocuments(), 0, "las revisadas no se barren");
    assert.deepEqual({ ...(await viewOf(luz)), submittedAt: null }, { status: "rejected", attemptsLeft: 2, response: "No se lee la fecha de nacimiento.", submittedAt: null });
    assert.equal((await request(`/api/admin/age/${row.id}/photo`, revisa)).status, 404);

    // Aprobar reactiva la cuenta, cierra el pedido de revisión y guarda la foto
    assert.equal((await send(luz)).status, 200);
    assert.equal((await files()).length, 1);
    assert.notDeepEqual(await files(), rejected);
    await db.insert(schema.appeal).values({ id: "ap1", userId: luz.id, suspendedAt: row.suspendedAt, body: "Tengo más de 18, es un error" });
    assert.equal((await decide(row.id, revisa, { decision: "approve", lift: true })).status, 200);
    assert.equal((await decide(row.id, revisa, { decision: "approve", lift: true })).status, 404);
    const [p] = await db.select().from(schema.profile).where(eq(schema.profile.userId, luz.id));
    assert.equal(p.suspendedAt, null);
    const [a] = await db.select().from(schema.appeal).where(eq(schema.appeal.id, "ap1"));
    assert.equal(a.status, "lifted");
    assert.equal(await sweepAgeDocuments(), 0, "sigue guardada aunque la suspensión terminó");
    const done = await rowOf(luz);
    assert.deepEqual([done.status, done.reviewedBy], ["approved", revisa.id]);
    assert.ok(done.fileKey);
  });

  await t.test("ya revisada, solo la abre y la borra la administración general", async () => {
    const [luz] = await db.select().from(schema.profile).where(eq(schema.profile.displayName, "Luz"));
    const people = async () => (await (await request("/api/admin/people", gabi, json({ q: luz.userId }))).json() as {
      people: { ageDocuments: { id: string; approved: boolean; reviewedAt: string }[] }[];
    }).people[0].ageDocuments;
    const [doc] = await people();
    assert.equal(doc.approved, true);
    assert.ok(doc.reviewedAt);
    const url = `/api/admin/age/kept/${doc.id}`;
    const why = "La persona pidió que la revisemos de nuevo";
    const open = json({ reason: why });
    for (const who of [revisa, mod, otra]) {
      assert.equal((await request(`${url}/photo`, who, open)).status, 403);
      assert.equal((await request(url, who, { method: "DELETE" })).status, 403);
    }
    assert.equal((await request(`${url}/photo`, undefined, open)).status, 401);
    assert.equal((await request(`${url}/photo`, gabi, json({ reason: "sí" }))).status, 400, "hace falta un motivo");
    const photo = await request(`${url}/photo`, gabi, open);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get("cache-control"), "no-store");
    // Quién la abrió, cuándo y por qué: lo ve también quien verifica edades, no solo la administración general
    const accesses = `/api/admin/age/accesses?userId=${luz.userId}`;
    assert.equal((await request(accesses, otra)).status, 403);
    for (const who of [gabi, revisa]) {
      const seen = await (await request(accesses, who)).json() as { by: string; at: string; reason: string }[];
      assert.equal(seen[0]!.reason, why);
      assert.ok(seen[0]!.by && !Number.isNaN(Date.parse(seen[0]!.at)));
      assert.ok(seen.length > 1 && seen.slice(1).every((a) => a.reason === "Para revisar la verificación"));
    }
    assert.equal((await request(url, gabi, { method: "DELETE" })).status, 200);
    assert.deepEqual(await files(), []);
    assert.deepEqual(await people(), []);
    assert.equal((await request(`${url}/photo`, gabi, open)).status, 404);
    const [row] = await db.select().from(schema.ageDocument).where(eq(schema.ageDocument.id, doc.id));
    assert.equal(row.status, "approved", "el resultado queda");
    const log = (await db.select().from(schema.modAction).where(eq(schema.modAction.actorId, gabi.id))).map((a) => a.action);
    assert.deepEqual(log.sort(), ["Borró un documento de edad ya revisado", "Vio un documento de edad ya revisado"]);
  });

  await t.test("la edad puede estar bien y la suspensión seguir por otra cosa", async () => {
    const beto = await suspended("Beto");
    assert.equal((await send(beto)).status, 200);
    assert.equal((await decide((await rowOf(beto)).id, revisa, { decision: "approve", lift: false })).status, 200);
    const [p] = await db.select().from(schema.profile).where(eq(schema.profile.userId, beto.id));
    assert.ok(p.suspendedAt);
    assert.equal((await viewOf(beto))?.status, "approved");
    assert.equal((await send(beto)).status, 409);
    assert.equal((await files()).length, 1);
    await deleteAccount(beto.id);
    assert.deepEqual(await files(), [], "se va con la cuenta");
  });

  await t.test("hay tres intentos, y arrepentirse borra la foto", async () => {
    const cami = await suspended("Cami");
    assert.equal((await send(cami)).status, 200);
    assert.equal((await request("/api/appeal/age", cami, { method: "DELETE" })).status, 200);
    assert.deepEqual(await files(), []);
    assert.equal((await request("/api/appeal/age", cami, { method: "DELETE" })).status, 409);
    for (let i = 0; i < 2; i++) {
      assert.equal((await send(cami)).status, 200);
      assert.equal((await decide((await rowOf(cami)).id, revisa, { decision: "reject", response: "No se lee la fecha." })).status, 200);
    }
    assert.equal((await viewOf(cami))?.attemptsLeft, 0);
    assert.equal((await send(cami)).status, 409);
    assert.equal((await files()).length, 1, "queda solo la última");
    // Una pendiente no se puede abrir por el camino de las revisadas
    const dina = await suspended("Dina");
    assert.equal((await send(dina)).status, 200);
    assert.equal((await request(`/api/admin/age/kept/${(await rowOf(dina)).id}/photo`, gabi, json({ reason: "Un motivo de prueba" }))).status, 404);
    await deleteAccount(cami.id);
    await deleteAccount(dina.id);
    assert.deepEqual(await files(), []);
  });

  await t.test("no queda ningún documento de más", async () => {
    const [dani, eli, fran] = [await suspended("Dani"), await suspended("Eli"), await suspended("Fran")];
    for (const a of [dani, eli, fran]) assert.equal((await send(a)).status, 200);
    assert.equal(await sweepAgeDocuments(), 0, "los que esperan revisión se quedan");
    assert.equal((await files()).length, 3);

    // Dani: la reactivan por otro lado. Eli: pasaron 30 días sin que nadie la mire. Fran: borra su cuenta
    assert.equal((await request(`/api/admin/users/${dani.id}/unsuspend`, mod, { method: "POST" })).status, 200);
    await db.update(schema.ageDocument).set({ submittedAt: new Date(Date.now() - 31 * 86_400_000) }).where(eq(schema.ageDocument.userId, eli.id));
    assert.equal(await sweepAgeDocuments(), 2);
    assert.equal((await files()).length, 1);
    const view = await viewOf(eli);
    assert.equal(view?.status, "available");
    assert.equal(view?.attemptsLeft, 3, "no pierde el intento");
    await deleteAccount(fran.id);
    assert.deepEqual(await files(), []);
    assert.equal(await rowOf(fran), undefined);

    // Un archivo que no se pudo borrar al arrepentirse se borra en la próxima pasada
    assert.equal((await send(eli)).status, 200);
    await db.update(schema.ageDocument).set({ status: "requested" }).where(eq(schema.ageDocument.userId, eli.id));
    assert.equal(await sweepAgeDocuments(), 1);
    assert.deepEqual(await files(), []);
  });
});
