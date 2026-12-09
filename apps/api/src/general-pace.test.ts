import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/** El ritmo del chat general lo cambia solo la administración general. */
test("el ritmo del general lo cambia solo la administración general", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-ritmo-"));
  const origin = "http://localhost:3001";
  process.env.DATABASE_URL = "";
  process.env.DATA_DIR = dataDir;
  process.env.DATA_KEY = randomBytes(32).toString("base64");
  process.env.NODE_ENV = "test";
  process.env.APP_URL = origin;
  process.env.SMTP_URL = "";
  process.env.BETTER_AUTH_SECRET = "clave-local-de-pruebas-del-ritmo-qule";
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
  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", adminRoutes);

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
  env.ADMIN_USER_IDS.push(gabi.id);
  // Juan modera reportes, pero no administra
  await db.insert(schema.staffPermission).values({ userId: juan.id, permission: "reports" });
  await db.insert(schema.group).values([{ id: "general", name: "General", isGeneral: true }, { id: "otro", name: "Otro" }]);
  const pace = (who: Account | undefined, messages: unknown) =>
    request("/api/admin/general/pace", who, { method: "PUT", body: JSON.stringify({ messages }) });
  const rulesOf = async (id: string) => (await db.select().from(schema.group).where(eq(schema.group.id, id)))[0].spamRules;
  const before = await rulesOf("general");

  assert.equal((await pace(undefined, 4)).status, 401);
  assert.equal((await pace(juan, 4)).status, 403);
  for (const bad of [0, 7, 1.5, "4", null]) assert.equal((await pace(gabi, bad)).status, 400);
  assert.deepEqual(await rulesOf("general"), before);

  assert.equal((await pace(gabi, 4)).status, 200);
  assert.deepEqual(await rulesOf("general"), { ...before, burst: 4, intervalSeconds: 30, rotationMax: 5 });
  assert.deepEqual(await rulesOf("otro"), before);
  const [log] = await db.select().from(schema.modAction);
  assert.equal(log.actorId, gabi.id);
  assert.equal(log.details, "4 cada 2 minutos");

  // Con 4 cada 2 minutos salen cuatro seguidos; el quinto espera a que se cumplan los 2 minutos del primero
  const { nextSlot } = await import("./antispam.js");
  const now = new Date();
  const slot = async () => nextSlot({
    groupId: "general", userId: juan.id, userCreatedAt: new Date(0), rules: await rulesOf("general"), now,
  });
  for (let i = 0; i < 4; i++) {
    const s = await slot();
    assert.ok(s.ok && s.at.getTime() === now.getTime());
    await db.insert(schema.groupMessage).values({
      id: `m${i}`, groupId: "general", userId: juan.id, status: "published", body: "Hola", scheduledAt: now,
    });
  }
  const fifth = await slot();
  assert.ok(fifth.ok && fifth.at.getTime() === now.getTime() + 120_000);

  assert.equal((await pace(gabi, 1)).status, 200);
  assert.deepEqual(await rulesOf("general"), { ...before, burst: 1, intervalSeconds: 120, rotationMax: 3 });
});
