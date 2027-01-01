import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { cleanHandle, handleProblem, isHandle } from "@mortero/shared/handle";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/** El usuario único: reglas, elegirlo una sola vez, buscarlo por coincidencia exacta y lo que pasa al borrarlo. */

const origin = "http://localhost:3001";
const dataDir = await mkdtemp(path.join(tmpdir(), "qule-usuarios-"));
Object.assign(process.env, {
  DATABASE_URL: "", DATA_DIR: dataDir, DATA_KEY: randomBytes(32).toString("base64"), NODE_ENV: "test", APP_URL: origin,
  SMTP_URL: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-usuarios-qule", ADMIN_USER_IDS: "",
});

const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
const { env } = await import("./env.js");
const { auth } = await import("./auth.js");
const { adminRoutes } = await import("./routes/admin.js");
const { meRoutes } = await import("./routes/me.js");
const { socialRoutes } = await import("./routes/social.js");

const app = new Hono<AppEnv>();
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
for (const routes of [adminRoutes, meRoutes, socialRoutes]) app.route("/api", routes);

type Account = { id: string; cookie: string };
const request = (url: string, account?: Account, method = "GET", json?: unknown) => {
  const headers = new Headers({ origin, ...(json ? { "content-type": "application/json" } : {}) });
  if (account) headers.set("cookie", account.cookie);
  return app.request(new URL(`/api${url}`, origin), { method, headers, body: json ? JSON.stringify(json) : undefined });
};
const claim = (account: Account, handle: string) => request("/me/handle", account, "PUT", { handle });
const handleOf = async (id: string) => (await db.select({ handle: schema.profile.handle }).from(schema.profile).where(eq(schema.profile.userId, id)))[0]?.handle;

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

let fede: Account, ana: Account, beto: Account, gabi: Account;
before(async () => {
  await runMigrations();
  [fede, ana, beto, gabi] = [await account("Fede"), await account("Ana"), await account("Beto"), await account("Gabi")];
  env.ADMIN_USER_IDS.push(gabi.id);
});
after(async () => {
  await closeDb();
  await rm(dataDir, { recursive: true, force: true });
});

test("qué usuarios valen", () => {
  assert.equal(cleanHandle("  @Fede_BA "), "fede_ba");
  for (const ok of ["fede_ba", "abc", "a1_", "qulegordo", "badminton", "x".repeat(20)]) assert.equal(handleProblem(ok), null, ok);
  for (const bad of ["", "ab", "x".repeat(21), "fede.ba", "fede-ba", "peña", "josé", "fede ba", "12345", "___", "f\u0435de", "a/b"]) assert.ok(handleProblem(bad), bad);
  for (const reserved of ["admin", "qule", "qule_ar", "qulear_oficial", "soporte2", "so_porte", "moderacion"]) assert.ok(!isHandle(reserved), reserved);
});

test("ninguna pantalla de la app puede ser el usuario de alguien", async () => {
  const source = await readFile(new URL("../../web/src/App.tsx", import.meta.url), "utf8");
  const first = new Set([...source.matchAll(/<Route path="\/([a-z][\w-]*)/g)].map((m) => m[1]));
  assert.ok(first.size > 10, "no se encontraron las rutas en App.tsx");
  for (const word of first) assert.ok(!isHandle(word), `Falta "${word}" en las palabras reservadas (packages/shared/src/handle.ts)`);
});

test("se elige una sola vez y no se repite", async () => {
  assert.equal((await request("/me/handle", undefined, "PUT", { handle: "fede_ba" })).status, 401);
  assert.equal((await claim(fede, "admin")).status, 400);
  assert.equal((await claim(fede, "fede.ba")).status, 400);
  const res = await claim(fede, "@Fede_BA");
  assert.deepEqual([res.status, await res.json()], [200, { handle: "fede_ba" }]);
  // El mismo pedido repetido no falla; otro usuario, sí
  assert.equal((await claim(fede, "fede_ba")).status, 200);
  assert.equal((await claim(fede, "fede_nuevo")).status, 409);
  assert.equal(await handleOf(fede.id), "fede_ba");
  // El intento fallido no dejó reservado "fede_nuevo", y el de Fede no lo puede usar nadie más
  assert.equal((await claim(ana, "FEDE_BA")).status, 409);
  assert.equal((await claim(ana, "fede_nuevo")).status, 200);
  // Guardar el perfil no lo cambia
  await request("/me/profile", fede, "PUT", { displayName: "Fede", handle: "otro_mas" });
  assert.equal(await handleOf(fede.id), "fede_ba");
});

test("si dos personas piden el mismo a la vez, lo tiene una sola", async () => {
  const [x, y] = [await account("Equis"), await account("Ygriega")];
  const codes = (await Promise.all([claim(x, "disputado"), claim(y, "disputado")])).map((r) => r.status).sort();
  assert.deepEqual(codes, [200, 409]);
});

test("se encuentra solo por el usuario exacto, y sin contar por qué no aparece", async () => {
  assert.equal((await request("/handles/fede_ba")).status, 401);
  const res = await request("/handles/@FEDE_BA", beto);
  assert.equal(res.status, 200);
  const person = await res.json() as Record<string, unknown>;
  assert.deepEqual([person.id, person.name, person.handle], [fede.id, "Fede", "fede_ba"]);
  const profile = await (await request(`/users/${fede.id}`, beto)).json() as { handle: string };
  assert.equal(profile.handle, "fede_ba");

  const missing = async (handle = "fede_ba") => {
    const r = await request(`/handles/${handle}`, beto);
    return [r.status, await r.text()];
  };
  const nobody = await missing("no_existe");
  assert.equal(nobody[0], 404);
  assert.deepEqual(await missing("fede_b"), nobody);
  // Con un bloqueo, en cualquiera de las dos direcciones
  for (const [blockerId, blockedId] of [[fede.id, beto.id], [beto.id, fede.id]]) {
    await db.insert(schema.block).values({ blockerId, blockedId });
    assert.deepEqual(await missing(), nobody);
    await db.delete(schema.block);
  }
  await db.update(schema.profile).set({ suspendedAt: new Date() }).where(eq(schema.profile.userId, fede.id));
  assert.deepEqual(await missing(), nobody);
  await db.update(schema.profile).set({ suspendedAt: null, incognito: true }).where(eq(schema.profile.userId, fede.id));
  assert.equal((await missing())[0], 200, "en incógnito se encuentra: lo compartió a propósito");
});

test("moderación lo puede sacar, y el anterior no vuelve a quedar libre", async () => {
  const reset = (who: Account) => request(`/admin/users/${fede.id}/handle`, who, "DELETE");
  assert.equal((await reset(beto)).status, 403);
  const found = await (await request("/admin/people", gabi, "POST", { q: "@fede_ba" })).json() as { people: { id: string; handle: string }[] };
  assert.deepEqual(found.people.map((p) => [p.id, p.handle]), [[fede.id, "fede_ba"]]);
  assert.equal((await reset(gabi)).status, 200);
  assert.equal((await reset(gabi)).status, 404);
  const log = await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, fede.id));
  assert.equal(log.length, 1);
  assert.ok(!JSON.stringify(log).includes("fede_ba"), "el Registro no dice cuál era");
  assert.equal((await claim(beto, "fede_ba")).status, 409);
  assert.equal((await claim(fede, "fede_ba")).status, 409);
  assert.equal((await claim(fede, "fede_dos")).status, 200);
});

test("al borrar la cuenta queda reservado, sin guardar cuál era ni de quién", async () => {
  const { deleteAccount } = await import("./deleteAccount.js");
  await deleteAccount(fede.id);
  assert.equal((await request("/handles/fede_dos", beto)).status, 404);
  assert.equal((await claim(beto, "fede_dos")).status, 409);
  const claims = await db.select().from(schema.handleClaim);
  assert.ok(claims.length >= 4);
  for (const row of claims) {
    assert.deepEqual(Object.keys(row), ["hash"]);
    assert.match(row.hash, /^[0-9a-f]{64}$/);
  }
});
