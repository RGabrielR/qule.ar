import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

test("el buzón lo lee todo el equipo, pero publicar y descartar pide el permiso Sugerencias", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-buzon-equipo-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATA_DIR: dataDir, DATABASE_URL: "", NODE_ENV: "test", APP_URL: origin, ADMIN_USER_IDS: "", ADMIN_EMAILS: "", SMTP_URL: "",
    SIGNUP_POW_BITS: "0", DATA_KEY: randomBytes(32).toString("base64"), BETTER_AUTH_SECRET: "clave-local-de-pruebas-del-buzon-qule",
  });
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  t.after(async () => {
    try { await closeDb(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  t.mock.method(console, "log", () => {});
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { suggestionRoutes } = await import("./routes/suggestions.js");
  const app = new Hono<AppEnv>();
  app.post("/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", suggestionRoutes);

  async function account(name: string) {
    const response = await app.request(origin + "/api/auth/sign-up/email", {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name, email: `${name}@example.test`, password: "contraseña local de pruebas" }),
    });
    assert.equal(response.status, 200);
    const { user } = await response.json() as { user: { id: string } };
    return { id: user.id, cookie: response.headers.getSetCookie().map((line) => line.split(";", 1)[0]).join("; ") };
  }
  const [mod, editor, person] = [await account("moderador"), await account("editor"), await account("persona")];
  await db.insert(schema.staffPermission).values([
    { userId: mod.id, permission: "reports" }, { userId: editor.id, permission: "suggestions" },
  ]);
  await db.insert(schema.suggestion).values(Array.from({ length: 56 }, (_, i) => ({
    id: `s${String(i).padStart(2, "0")}`, kind: "idea", body: `Sugerencia ${i}`, createdAt: new Date(Date.UTC(2026, 0, 1, 0, i)),
  })));
  const request = (who: { cookie: string }, url: string, init?: RequestInit) =>
    app.request(origin + "/api/admin/suggestions" + url, { ...init, headers: { origin, cookie: who.cookie, "content-type": "application/json" } });
  type List = { pending: { id: string }[]; total: number; canManage: boolean };
  const list = async (who: { cookie: string }, url = "") => {
    const response = await request(who, url);
    assert.equal(response.status, 200);
    return await response.json() as List;
  };

  // Sin "Ver más" se ven las 50 más viejas, y el total avisa que hay otras
  const first = await list(mod);
  assert.deepEqual([first.pending.length, first.total, first.canManage], [50, 56, false]);
  const all = await list(mod, "?limit=100");
  assert.deepEqual([all.pending.length, all.pending.at(-1)!.id], [56, "s55"]);
  assert.equal((await list(mod, "?limit=cualquiera")).pending.length, 50);

  assert.equal((await request(person, "")).status, 403);
  assert.equal((await request(mod, "/s00", { method: "DELETE" })).status, 403);
  assert.equal((await request(mod, "/s00/publish", { method: "POST", body: "{}" })).status, 403);
  assert.equal((await list(editor)).canManage, true);
  assert.equal((await request(editor, "/s00", { method: "DELETE" })).status, 200);
  assert.equal((await list(mod)).total, 55);
});
