import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

test("Sección para devs: solo llega lo revisado, la toma una persona y la clave del agente no abre nada más", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-devs-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATA_DIR: dataDir, DATABASE_URL: "", NODE_ENV: "test", APP_URL: origin, ADMIN_USER_IDS: "", ADMIN_EMAILS: "", SMTP_URL: "",
    SIGNUP_POW_BITS: "0", DATA_KEY: randomBytes(32).toString("base64"), BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-devs-qule",
  });
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  t.after(async () => {
    try { await closeDb(); } finally { await rm(dataDir, { recursive: true, force: true }); }
  });
  t.mock.method(console, "log", () => {});
  await runMigrations();
  const { auth } = await import("./auth.js");
  const app = new Hono<AppEnv>();
  app.post("/api/auth/*", (c) => auth.handler(c.req.raw));
  for (const routes of [
    (await import("./routes/me.js")).meRoutes, (await import("./routes/admin.js")).adminRoutes,
    (await import("./routes/suggestions.js")).suggestionRoutes, (await import("./routes/devs.js")).devRoutes,
  ]) app.route("/api", routes);

  type Auth = Record<string, string>;
  async function account(name: string, ...permissions: string[]) {
    const response = await app.request(origin + "/api/auth/sign-up/email", {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name, email: `${name}@example.test`, password: "contraseña local de pruebas" }),
    });
    assert.equal(response.status, 200);
    const { user } = await response.json() as { user: { id: string } };
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    if (permissions.length) await db.insert(schema.staffPermission).values(permissions.map((permission) => ({ userId: user.id, permission })));
    const cookie = response.headers.getSetCookie().map((line) => line.split(";", 1)[0]).join("; ");
    return { id: user.id, auth: { cookie } as Auth };
  }
  const editor = await account("editor", "suggestions");
  const ana = await account("ana", "dev");
  const beto = await account("beto", "dev");
  const persona = await account("persona");

  async function call(who: Auth, method: string, url: string, body?: object) {
    const response = await app.request(`${origin}/api${url}`, {
      method, headers: { origin, "content-type": "application/json", ...who }, body: body && JSON.stringify(body),
    });
    return { status: response.status, json: await response.json().catch(() => null) as any };
  }

  const ids = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
  await db.insert(schema.suggestion).values(ids.map((id, i) => ({ id, kind: "idea", body: "Lo pide Juan, 11 5555 5555: un modo claro", aiNotice: i === 0 })));
  const url = `/devs/suggestions/${ids[0]}`;

  // Sin revisar no llega a devs, y con el permiso Devs no se entra a Moderación ni al buzón
  assert.deepEqual((await call(ana.auth, "GET", "/devs/suggestions")).json, { open: [], done: [] });
  assert.equal((await call(ana.auth, "GET", url)).status, 404);
  assert.equal((await call(ana.auth, "POST", `${url}/take`)).status, 404);
  assert.equal((await call(ana.auth, "GET", "/admin/suggestions")).status, 403);
  assert.equal((await call(ana.auth, "GET", "/admin/stats")).status, 403);
  assert.equal((await call(ana.auth, "GET", "/me")).json.user.isAdmin, false);
  assert.equal((await call(ana.auth, "POST", `/admin/suggestions/${ids[0]}/devs`, { title: "Modo claro", body: "Un modo claro para la app" })).status, 403);

  // Al pasarla queda el texto revisado, sin caracteres escondidos, y sale del buzón
  const pass = { title: "Modo claro", body: "Un modo\u202E claro\u{E0041}\u001B[2J para la app" };
  assert.equal((await call(editor.auth, "POST", `/admin/suggestions/${ids[0]}/devs`, pass)).status, 200);
  assert.equal((await call(editor.auth, "POST", `/admin/suggestions/${ids[0]}/devs`, pass)).status, 409);
  assert.equal((await call(editor.auth, "DELETE", `/admin/suggestions/${ids[0]}`)).status, 404);
  assert.equal((await call(editor.auth, "GET", "/admin/suggestions")).json.total, 1);
  const { publishSuggestion } = await import("./suggestions.js");
  assert.equal(await publishSuggestion(ids[0], "Otra vez", "Otra vez", async () => "https://example.test/1"), null);
  const seen = (await call(ana.auth, "GET", url)).json;
  assert.deepEqual([seen.title, seen.body, seen.assignee, seen.mine], ["Modo claro", "Un modo claro[2J para la app", null, false]);

  // La que se mandó sin ver el aviso de IA no pasa y sigue en el buzón; el formulario nuevo la marca y el viejo no
  assert.equal((await call(editor.auth, "POST", `/admin/suggestions/${ids[1]}/devs`, pass)).status, 409);
  for (const extra of [{}, { aiNotice: true }]) {
    assert.equal((await call(persona.auth, "POST", "/suggestions", { kind: "error", body: "El chat no anda", ...extra })).status, 200);
  }
  const waiting = (await call(editor.auth, "GET", "/admin/suggestions")).json.pending as { id: string; kind: string; aiNotice: boolean }[];
  assert.ok(waiting.some((s) => s.id === ids[1] && !s.aiNotice));
  assert.deepEqual(waiting.filter((s) => s.kind === "error").map((s) => s.aiNotice).sort(), [false, true]);

  // El link no abre sin sesión ni para quien no es del equipo
  assert.equal((await call({}, "GET", url)).status, 401);
  assert.equal((await call(persona.auth, "GET", url)).status, 403);
  // Como el comando: inventa la clave y solo manda el hash
  const request = () => {
    const key = `qule_dev_${randomBytes(32).toString("base64url")}`;
    return { hash: createHash("sha256").update(key).digest("hex"), auth: { authorization: `Bearer ${key}` } as Auth };
  };
  const first = request();
  for (const who of [persona, editor]) assert.equal((await call(who.auth, "POST", "/devs/key", { hash: first.hash })).status, 403);

  // La clave del agente toma a nombre de su dueña, y no sirve para nada más
  const agent = first.auth;
  assert.equal((await call(agent, "GET", "/devs/suggestions")).status, 401, "sin autorizar no entra");
  assert.equal((await call(ana.auth, "POST", "/devs/key", { hash: "corto" })).status, 400);
  const authorized = await call(ana.auth, "POST", "/devs/key", { hash: first.hash });
  const hours = (new Date(authorized.json.expiresAt).getTime() - Date.now()) / 3_600_000;
  assert.ok(hours > 23.9 && hours <= 24, "dura un día");
  // El link sirve una vez: ni lo estira ni lo usa otra cuenta
  for (const who of [ana, beto]) assert.equal((await call(who.auth, "POST", "/devs/key", { hash: first.hash })).status, 409);
  assert.equal((await call({ authorization: `Bearer ${first.hash}` }, "GET", "/devs/suggestions")).status, 401, "el hash del link no es la clave");
  const takes = await Promise.all([call(agent, "POST", `${url}/take`), call(beto.auth, "POST", `${url}/take`)]);
  assert.deepEqual(takes.map((r) => r.status).sort(), [200, 409]);
  if (takes[0]!.status !== 200) {
    assert.equal((await call(beto.auth, "POST", `${url}/release`)).status, 200);
    assert.equal((await call(agent, "POST", `${url}/take`)).status, 200);
  }
  assert.equal((await call(agent, "POST", `${url}/take`)).json.mine, true);
  const forBeto = (await call(beto.auth, "GET", url)).json;
  assert.deepEqual([forBeto.assignee, forBeto.mine, "assigneeId" in forBeto], ["ana", false, false]);
  assert.equal((await call(beto.auth, "POST", `${url}/release`)).status, 403);
  assert.equal((await call(beto.auth, "POST", `${url}/done`)).status, 403);
  for (const [method, path] of [["GET", "/me"], ["GET", "/admin/suggestions"], ["GET", "/devs/key"], ["POST", "/devs/key"], ["DELETE", url]] as const) {
    assert.equal((await call(agent, method, path)).status, 401, `${method} ${path}`);
  }

  // Hecha, reabierta y borrada
  assert.equal((await call(agent, "POST", `${url}/done`)).status, 200);
  const listed = (await call(ana.auth, "GET", "/devs/suggestions")).json;
  assert.deepEqual([listed.open.length, listed.done.length], [0, 1]);
  assert.equal((await call(beto.auth, "POST", `${url}/take`)).status, 409);
  assert.equal((await call(editor.auth, "POST", `${url}/release`)).json.assignee, null);
  assert.equal((await call(ana.auth, "DELETE", url)).status, 403);

  // La clave deja de andar si autorizan otra, vence, le sacan el permiso o suspenden la cuenta
  const works = async (auth: Auth) => (await call(auth, "GET", "/devs/suggestions")).status;
  const second = request();
  assert.equal((await call(ana.auth, "POST", "/devs/key", { hash: second.hash })).status, 200);
  const next = second.auth;
  assert.deepEqual([await works(agent), await works(next)], [401, 200]);
  const { profile, devKey, staffPermission } = schema;
  await db.update(profile).set({ suspendedAt: new Date() }).where(eq(profile.userId, ana.id));
  assert.equal(await works(next), 401);
  await db.update(profile).set({ suspendedAt: null }).where(eq(profile.userId, ana.id));
  assert.equal(await works(next), 200);
  await db.delete(staffPermission).where(eq(staffPermission.userId, ana.id));
  assert.equal(await works(next), 401);
  await db.insert(staffPermission).values({ userId: ana.id, permission: "dev" });
  await db.update(devKey).set({ expiresAt: new Date(Date.now() - 1000) });
  assert.equal(await works(next), 401);
  // Vencido, el mismo link no lo revive; con uno nuevo entra, y el agente puede cortar su propio acceso
  assert.equal((await call(ana.auth, "POST", "/devs/key", { hash: second.hash })).status, 409);
  const third = request();
  assert.equal((await call(ana.auth, "POST", "/devs/key", { hash: third.hash })).status, 200);
  assert.equal((await call(third.auth, "DELETE", "/devs/key")).status, 200);
  assert.equal(await works(third.auth), 401);

  // Si se borra la cuenta de quien la tenía, vuelve a quedar libre
  assert.equal((await call(beto.auth, "POST", `${url}/take`)).status, 200);
  await db.delete(schema.user).where(eq(schema.user.id, beto.id));
  assert.equal((await call(editor.auth, "GET", url)).json.assignee, null);
  assert.equal((await call(editor.auth, "DELETE", url)).status, 200);
  assert.equal((await call(editor.auth, "GET", url)).status, 404);
});
