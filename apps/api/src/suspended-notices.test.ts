import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/**
 * A una cuenta suspendida no le llegan avisos y no se le puede escribir: no puede entrar a leer, y quien le escribe
 * creería que no le contestan (ver #430). Cuando la suspensión vence, todo vuelve a funcionar sin hacer nada.
 */
test("cuentas suspendidas: sin avisos y sin mensajes nuevos, y vuelven al vencer", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-suspendida-avisos-"));
  const origin = "http://localhost:3001";
  process.env.DATABASE_URL = "";
  process.env.DATA_DIR = dataDir;
  process.env.DATA_KEY = randomBytes(32).toString("base64");
  process.env.NODE_ENV = "test";
  process.env.APP_URL = origin;
  process.env.SMTP_URL = "";
  process.env.VAPID_PUBLIC_KEY = "";
  process.env.VAPID_PRIVATE_KEY = "";
  process.env.BETTER_AUTH_SECRET = "clave-local-de-pruebas-de-avisos-qule";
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
  const { auth } = await import("./auth.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { canNotify } = await import("./push.js");

  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", socialRoutes);

  type Account = { id: string; cookie: string };
  const request = (url: string, account?: Account, init?: RequestInit) => {
    const headers = new Headers(init?.headers);
    headers.set("origin", origin);
    if (account) headers.set("cookie", account.cookie);
    return app.request(new URL(url, origin), { ...init, headers });
  };
  const json = (method: string, body?: unknown): RequestInit =>
    ({ method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });

  async function account(name: string): Promise<Account> {
    const res = await request("/api/auth/sign-up/email", undefined, json("POST", {
      name, email: `${name.toLowerCase()}@example.test`, password: "una frase sintética de prueba",
    }));
    assert.equal(res.status, 200);
    const { user } = await res.json() as { user: { id: string } };
    const cookie = res.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, cookie };
  }
  const suspend = (id: string, suspendedUntil: Date | null) =>
    db.update(schema.profile).set({ suspendedAt: new Date(Date.now() - 60_000), suspendedUntil, suspendReason: "Prueba" })
      .where(eq(schema.profile.userId, id));
  const sent = async (conversationId: string) =>
    (await db.select().from(schema.directMessage).where(eq(schema.directMessage.conversationId, conversationId))).length;

  const ana = await account("Ana");
  const beto = await account("Beto");
  const caro = await account("Caro");

  // Ana ya tenía una charla con Beto antes de que lo suspendieran
  const opened = await request("/api/conversations", ana, json("POST", { userId: beto.id }));
  assert.equal(opened.status, 200);
  const { id: conversationId } = await opened.json() as { id: string };
  assert.equal((await request(`/api/conversations/${conversationId}/messages`, ana, json("POST", { body: "Hola" }))).status, 200);
  assert.equal(await sent(conversationId), 1);
  assert.equal(await canNotify(beto.id, "mensajes"), true);

  await suspend(beto.id, null);
  assert.equal(await canNotify(beto.id), false, "ni los avisos sin tipo");
  assert.equal(await canNotify(beto.id, "mensajes"), false);
  assert.equal(await canNotify(beto.id, "grupos"), false);
  assert.equal(await canNotify(ana.id, "mensajes"), true, "a las demás les siguen llegando");

  // No se le puede seguir escribiendo en la charla que ya existía, ni abrirle una nueva
  const again = await request(`/api/conversations/${conversationId}/messages`, ana, json("POST", { body: "¿Estás?" }));
  assert.equal(again.status, 404);
  assert.equal(await sent(conversationId), 1, "el mensaje no se guarda");
  assert.equal((await request("/api/conversations", caro, json("POST", { userId: beto.id }))).status, 404);

  // Una suspensión que ya venció no frena nada
  await suspend(beto.id, new Date(Date.now() - 1000));
  assert.equal(await canNotify(beto.id, "mensajes"), true);
  assert.equal((await request(`/api/conversations/${conversationId}/messages`, ana, json("POST", { body: "¡Volviste!" }))).status, 200);
  assert.equal((await request("/api/conversations", caro, json("POST", { userId: beto.id }))).status, 200);

  // Lo que eligió cada quien se sigue respetando
  await db.update(schema.profile).set({ notifyPrefs: { mensajes: false } }).where(eq(schema.profile.userId, ana.id));
  assert.equal(await canNotify(ana.id, "mensajes"), false);
  assert.equal(await canNotify(ana.id, "toques"), true);
  assert.equal(await canNotify(ana.id), true);
});
