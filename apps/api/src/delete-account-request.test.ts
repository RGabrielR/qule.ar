import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/** Pedido de supresión: solo la administración general borra una cuenta desde Personas, y queda registrado. */
test("borrar una cuenta por pedido de supresión", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-supresion-"));
  const origin = "http://localhost:3001";
  process.env.DATABASE_URL = "";
  process.env.DATA_DIR = dataDir;
  process.env.DATA_KEY = randomBytes(32).toString("base64");
  process.env.NODE_ENV = "test";
  process.env.APP_URL = origin;
  process.env.SMTP_URL = "";
  process.env.BETTER_AUTH_SECRET = "clave-local-de-pruebas-de-supresion-qule";
  process.env.ADMIN_USER_IDS = "";
  let close: (() => Promise<void>) | undefined;
  t.after(async () => {
    try { await close?.(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });

  t.mock.method(console, "log", () => {});
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  close = closeDb;
  await runMigrations();
  const { env } = await import("./env.js");
  const { auth } = await import("./auth.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { meRoutes } = await import("./routes/me.js");
  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", adminRoutes);
  app.route("/api", meRoutes);

  type Account = { id: string; cookie: string };
  const request = (url: string, account?: Account, init?: RequestInit) => {
    const headers = new Headers({ origin, ...(init?.body ? { "content-type": "application/json" } : {}) });
    if (account) headers.set("cookie", account.cookie);
    return app.request(new URL(url, origin), { ...init, headers });
  };
  async function account(name: string): Promise<Account> {
    const res = await app.request(new URL("/api/auth/sign-up/email", origin), {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name, email: `${name.toLowerCase()}@example.test`, password: "una frase sintética de prueba" }),
    });
    assert.equal(res.status, 200);
    const { user } = await res.json() as { user: { id: string } };
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, cookie: res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ") };
  }

  const gabi = await account("Gabi");
  const juan = await account("Juan");
  const tito = await account("Tito");
  const lucho = await account("Lucho");
  const pepe = await account("Pepe");
  env.ADMIN_USER_IDS.push(gabi.id);
  await db.insert(schema.staffPermission).values([
    { userId: juan.id, permission: "reports" }, { userId: juan.id, permission: "sanctions" },
  ]);
  const { eq } = await import("drizzle-orm");
  const exists = async (id: string) => (await db.select({ id: schema.user.id }).from(schema.user).where(eq(schema.user.id, id))).length > 0;
  const remove = (who: Account, id: string, body: unknown = { confirm: "borrar" }) =>
    request(`/api/admin/users/${id}/delete`, who, { method: "POST", body: JSON.stringify(body) });

  // Moderación con permisos chicos y el resto no pueden; sin la confirmación tampoco
  assert.equal((await remove(juan, tito.id)).status, 403);
  assert.equal((await remove(lucho, tito.id)).status, 403);
  assert.equal((await remove(gabi, tito.id, {})).status, 400);
  assert.equal((await remove(gabi, gabi.id)).status, 403);
  assert.equal((await remove(gabi, "no-existe")).status, 404);
  assert.equal(await exists(tito.id), true);

  // Con un reporte urgente abierto, primero se resuelve
  await db.insert(schema.report).values({ id: "r-urgente", reporterId: pepe.id, targetUserId: lucho.id, reason: "menor de edad" });
  assert.equal((await remove(gabi, lucho.id)).status, 409);
  assert.equal(await exists(lucho.id), true);

  // La administración general la borra: se va la cuenta con su perfil y queda registrado, sin el mail
  assert.equal((await remove(gabi, tito.id)).status, 200);
  assert.equal(await exists(tito.id), false);
  assert.equal((await db.select().from(schema.profile).where(eq(schema.profile.userId, tito.id))).length, 0);
  const [log] = await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, tito.id));
  assert.equal(log?.actorId, gabi.id);
  assert.match(log!.action, /pedido de supresión/);
  assert.equal(log!.details, null);
  assert.equal((await remove(gabi, tito.id)).status, 404);

  // "Borrar mi cuenta" sigue andando con la misma función
  // Las fotos de Para ya tampoco quedan en el disco
  const { saveImage, readImage } = await import("./storage.js");
  const { default: sharp } = await import("sharp");
  const key = await saveImage(new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "teal" } }).png().toBuffer()).buffer);
  await db.insert(schema.paraYa).values({ userId: pepe.id, startedAt: new Date(), expiresAt: new Date(Date.now() + 60_000) });
  await db.insert(schema.paraYaPhoto).values({ key, userId: pepe.id });
  assert.ok(await readImage(key));
  assert.equal((await request("/api/me", pepe, { method: "DELETE" })).status, 200);
  assert.equal(await exists(pepe.id), false);
  assert.equal(await readImage(key).catch(() => null), null);
});
