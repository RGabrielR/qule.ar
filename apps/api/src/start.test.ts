import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

test("abrir la app: /start trae lo mismo que pedir cada lista por separado", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-start-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: origin, SMTP_URL: "", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "",
    BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-apertura",
  });
  let close: (() => Promise<void>) | undefined;
  t.after(async () => {
    try { await close?.(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  t.mock.method(console, "log", () => {});
  const { closeDb, runMigrations } = await import("./db/index.js");
  close = closeDb;
  await runMigrations();
  const { auth } = await import("./auth.js");
  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", (await import("./routes/me.js")).meRoutes);
  app.route("/api", (await import("./routes/groups.js")).groupRoutes);
  app.route("/api", (await import("./routes/social.js")).socialRoutes);
  app.route("/api", (await import("./routes/toques.js")).toqueRoutes);
  app.route("/api", (await import("./routes/start.js")).startRoutes);

  const request = (url: string, cookie = "", method = "GET", body?: unknown) => app.request(new URL(`/api${url}`, origin), {
    method, headers: { origin, cookie, "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  });
  async function ok<T>(res: Response | Promise<Response>) {
    const r = await res;
    assert.equal(r.status, 200, await r.clone().text());
    return await r.json() as T;
  }
  async function account(name: string, withProfile = true) {
    const res = await request("/auth/sign-up/email", "", "POST", { name, email: `${name.toLowerCase()}@example.test`, password: crypto.randomUUID() });
    const cookie = res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ");
    const { user } = await ok<{ user: { id: string } }>(res);
    if (withProfile) await ok(request("/me/profile", cookie, "PUT", { displayName: name, birthdate: "1990-01-01", acceptTerms: true }));
    return { id: user.id, cookie };
  }

  const ana = await account("Ana");
  const beto = await account("Beto");
  const nuevo = await account("Nuevo", false);
  const { id: chat } = await ok<{ id: string }>(request("/conversations", beto.cookie, "POST", { userId: ana.id }));
  await ok(request(`/conversations/${chat}/messages`, beto.cookie, "POST", { body: "Hola" }));
  await ok(request(`/users/${ana.id}/toques`, beto.cookie, "POST", { kind: "fuego" }));
  const { id: groupId } = await ok<{ id: string }>(request("/groups", beto.cookie, "POST", { name: "Mates de prueba" }));
  await ok(request(`/groups/${groupId}/invites`, beto.cookie, "POST", { userId: ana.id }));

  type Start = { groups: unknown[]; invites: unknown[]; conversations: { unread: number }[]; toques: { count: number } };
  const start = await ok<Start>(request("/start", ana.cookie));
  assert.equal(start.conversations.length, 1);
  assert.equal(start.conversations[0].unread, 1);
  assert.equal(start.invites.length, 1);
  assert.deepEqual(start.toques, { count: 1 });
  for (const [key, url] of [["groups", "/groups"], ["invites", "/invites"], ["conversations", "/conversations"], ["toques", "/toques/unseen"]] as const) {
    assert.deepEqual(start[key], await ok(request(url, ana.cookie)), url);
  }
  assert.equal((await request("/start")).status, 401);
  assert.equal((await request("/start", nuevo.cookie)).status, 403);
});
