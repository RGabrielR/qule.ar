import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AuthUser } from "./auth.js";
import type { AppEnv } from "./lib.js";
import { forgetSessions, rememberedSession, SESSION_MS } from "./sessionCache.js";

const account = (id: string) => ({ id, email: `${id}@example.test`, name: id, emailVerified: true, createdAt: new Date(0), updatedAt: new Date(0) }) as AuthUser;
const cookieOf = (token: string) => `better-auth.session_token=${token}.firma`;

test("la sesión se busca una vez por minuto, también si los pedidos salen juntos", async () => {
  let loads = 0;
  const t0 = Date.now();
  const load = async () => { loads++; return { user: account("ana"), session: { expiresAt: new Date(t0 + 10 * SESSION_MS) } }; };
  const ask = (now: number, cookie = cookieOf("uno")) => rememberedSession(cookie, load, now);
  const together = await Promise.all([ask(t0), ask(t0), ask(t0)]);
  assert.deepEqual(together.map((s) => s?.user.id), ["ana", "ana", "ana"]);
  await ask(t0 + SESSION_MS - 1);
  assert.equal(loads, 1);
  await ask(t0 + SESSION_MS);
  assert.equal(loads, 2);
  // Otra cookie, aunque cambie solo la firma, se valida aparte
  await ask(t0, "better-auth.session_token=uno.trucha");
  assert.equal(loads, 3);
});

test("no se recuerda una sesión inválida, una vencida ni un pedido con dos cookies de sesión", async () => {
  let loads = 0;
  const none = async () => { loads++; return null; };
  assert.equal(await rememberedSession(cookieOf("nada"), none), null);
  assert.equal(await rememberedSession(cookieOf("nada"), none), null);
  assert.equal(loads, 2);

  const t0 = Date.now();
  const soon = async () => { loads++; return { user: account("beto"), session: { expiresAt: new Date(t0 + 1000) } }; };
  await rememberedSession(cookieOf("corta"), soon, t0);
  await rememberedSession(cookieOf("corta"), soon, t0 + 999);
  assert.equal(loads, 3);
  await rememberedSession(cookieOf("corta"), soon, t0 + 1000);
  assert.equal(loads, 4);

  const two = `${cookieOf("a")}; __Secure-${cookieOf("b")}`;
  await rememberedSession(two, soon, t0);
  await rememberedSession(two, soon, t0);
  assert.equal(loads, 6);
});

test("olvidar una cuenta no toca a las demás, y lo que se estaba buscando no se guarda", async () => {
  const loads: Record<string, number> = { ana: 0, beto: 0 };
  let release: (() => void) | undefined;
  const load = (id: string, wait = false) => async () => {
    loads[id]++;
    if (wait) await new Promise<void>((r) => { release = r; });
    return { user: account(id), session: { expiresAt: new Date(Date.now() + 10 * SESSION_MS) } };
  };
  await rememberedSession(cookieOf("a1"), load("ana"));
  await rememberedSession(cookieOf("b1"), load("beto"));
  forgetSessions("ana");
  await rememberedSession(cookieOf("a1"), load("ana"));
  await rememberedSession(cookieOf("b1"), load("beto"));
  assert.deepEqual(loads, { ana: 2, beto: 1 });

  // La búsqueda leyó la sesión justo antes de que se cerrara: no tiene que quedar guardada
  forgetSessions("ana");
  const slow = rememberedSession(cookieOf("a1"), load("ana", true));
  forgetSessions("ana");
  release!();
  await slow;
  await rememberedSession(cookieOf("a1"), load("ana"));
  assert.equal(loads.ana, 4);
});

test("cerrar sesión, cambiar la contraseña, suspender o borrar la cuenta cortan al toque", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-sesion-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: origin, SMTP_URL: "",
    VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-sesion-qule",
  });
  let close: (() => Promise<void>) | undefined;
  t.after(async () => {
    try {
      await close?.();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  // Sin SMTP, el mail se muestra en la consola: lo capturamos para sacar el link
  const logs: string[] = [];
  t.mock.method(console, "log", (...args: unknown[]) => void logs.push(args.join(" ")));
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  close = closeDb;
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { meRoutes } = await import("./routes/me.js");
  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", meRoutes);
  app.route("/api", adminRoutes);

  const PASSWORD = "una frase sintética de prueba";
  const request = (url: string, cookie?: string, method = "GET", body?: unknown) =>
    app.request(new URL(url, origin), {
      method, headers: { origin, ...(cookie ? { cookie } : {}), ...(body ? { "content-type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const cookieFrom = (res: Response) => res.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ");
  async function signUp(name: string) {
    const email = `${name.toLowerCase()}@example.test`;
    const res = await request("/api/auth/sign-up/email", undefined, "POST", { name, email, password: PASSWORD });
    assert.equal(res.status, 200);
    const { user } = await res.json() as { user: { id: string } };
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, email, cookie: cookieFrom(res) };
  }
  const signIn = async (email: string, password = PASSWORD) => {
    const res = await request("/api/auth/sign-in/email", undefined, "POST", { email, password });
    assert.equal(res.status, 200);
    return cookieFrom(res);
  };
  /** Cómo contesta la API común y la de fotos (404: la sesión vale, la foto no existe). */
  const status = async (cookie: string) => [
    (await request("/api/me", cookie)).status,
    (await request("/api/files/no-existe.webp", cookie)).status,
  ];

  await t.test("cerrar sesión corta esa y no la de otro dispositivo", async () => {
    const ana = await signUp("Ana");
    const phone = await signIn(ana.email);
    assert.deepEqual(await status(ana.cookie), [200, 404]);
    assert.deepEqual(await status(phone), [200, 404]);
    assert.equal((await request("/api/auth/sign-out", ana.cookie, "POST", {})).status, 200);
    assert.deepEqual(await status(ana.cookie), [401, 401]);
    assert.deepEqual(await status(phone), [200, 404]);
  });

  await t.test("cambiar el nombre de la cuenta se ve en el pedido siguiente", async () => {
    const cookie = await signIn("ana@example.test");
    await request("/api/me", cookie);
    assert.equal((await request("/api/auth/update-user", cookie, "POST", { name: "Anita" })).status, 200);
    const me = await (await request("/api/me", cookie)).json() as { user: { name: string } };
    assert.equal(me.user.name, "Anita");
  });

  await t.test("recuperar la contraseña cierra las sesiones abiertas", async () => {
    const beto = await signUp("Beto");
    assert.deepEqual(await status(beto.cookie), [200, 404]);
    logs.length = 0;
    assert.equal((await request("/api/auth/request-password-reset", undefined, "POST", { email: beto.email, redirectTo: "/" })).status, 200);
    let token: string | undefined;
    for (let i = 0; i < 100 && !token; i++) {
      token = /reset-password\/([^?\s]+)/.exec(logs.join("\n"))?.[1];
      if (!token) await new Promise((r) => setTimeout(r, 20));
    }
    assert.ok(token, "no salió el mail para recuperar la contraseña");
    const other = "otra frase sintética de prueba";
    assert.equal((await request("/api/auth/reset-password", undefined, "POST", { newPassword: other, token })).status, 200);
    assert.deepEqual(await status(beto.cookie), [401, 401]);
    assert.deepEqual(await status(await signIn(beto.email, other)), [200, 404]);
  });

  await t.test("suspender corta al toque, también las fotos, y reactivar no revive la sesión vieja", async () => {
    const [mod, caro] = [await signUp("Mod"), await signUp("Caro")];
    await db.insert(schema.staffPermission).values({ userId: mod.id, permission: "sanctions" });
    assert.deepEqual(await status(caro.cookie), [200, 404]);
    const res = await request(`/api/admin/users/${caro.id}/suspend`, mod.cookie, "POST", { reason: "motivo de prueba" });
    assert.equal(res.status, 200, await res.clone().text());
    assert.deepEqual(await status(caro.cookie), [401, 401]);
    // Con una sesión nueva la suspensión sigue valiendo: se lee del perfil, no de la memoria
    const again = await signIn(caro.email);
    assert.equal((await request("/api/me/photos", again, "POST")).status, 403);
    assert.equal((await request("/api/files/no-existe.webp", again)).status, 403);
    await db.update(schema.profile).set({ suspendedAt: null }).where(eq(schema.profile.userId, caro.id));
    assert.deepEqual(await status(caro.cookie), [401, 401]);
  });

  await t.test("una suspensión puesta directo en la base corta la API aunque la sesión esté recordada", async () => {
    const dani = await signUp("Dani");
    assert.deepEqual(await status(dani.cookie), [200, 404]);
    await db.update(schema.profile).set({ suspendedAt: new Date() }).where(eq(schema.profile.userId, dani.id));
    assert.equal((await request("/api/me/photos", dani.cookie, "POST")).status, 403);
  });

  await t.test("al reclamar con Google una cuenta sin confirmar, la sesión que había deja de valer al toque", async () => {
    const { claimUnverifiedAccount } = await import("./googleLink.js");
    const fede = await signUp("Fede");
    assert.deepEqual(await status(fede.cookie), [200, 404]);
    await claimUnverifiedAccount(fede.id);
    assert.deepEqual(await status(fede.cookie), [401, 401]);
  });

  await t.test("borrar la cuenta corta las sesiones", async () => {
    const eli = await signUp("Eli");
    assert.deepEqual(await status(eli.cookie), [200, 404]);
    assert.equal((await request("/api/me", eli.cookie, "DELETE")).status, 200);
    assert.deepEqual(await status(eli.cookie), [401, 401]);
  });
});
