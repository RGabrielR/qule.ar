import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { and, eq } from "drizzle-orm";
import { handleOAuthUserInfo } from "better-auth/oauth2";

// Quien se registró con mail y contraseña y después entra con Google usando el mismo mail entra a la misma cuenta, si
// Google confirmó el mail. Si en qule.ar faltaba confirmarlo, la contraseña y las sesiones que había se borran: las pudo
// haber creado otra persona que registró antes ese mail (ver googleLink.ts).
test("Google se une a una cuenta con contraseña, y si faltaba confirmar el mail borra lo que había para entrar", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-google-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: origin, SMTP_URL: "",
    VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-google-qule",
    SIGNUP_POW_BITS: "0", GOOGLE_CLIENT_ID: "id-de-prueba", GOOGLE_CLIENT_SECRET: "secreto-de-prueba",
  });
  let close: (() => Promise<void>) | undefined;
  t.after(async () => {
    try {
      await close?.();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  // Sin SMTP, el mail de confirmación sale por la consola
  t.mock.method(console, "log", () => {});
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  close = closeDb;
  await runMigrations();
  const { auth } = await import("./auth.js");

  const email = "ana@example.test";
  const password = "una frase sintética de prueba";
  const signup = await auth.handler(new Request(new URL("/api/auth/sign-up/email", origin), {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({ name: "Ana", email, password }),
  }));
  assert.equal(signup.status, 200);
  const [ana] = await db.select().from(schema.user).where(eq(schema.user.email, email));
  assert.equal(ana.emailVerified, false);

  // Lo que hace el callback de Google con el perfil que devuelve Google (mail ya verificado por Google)
  const ctx = { context: await auth.$context } as unknown as Parameters<typeof handleOAuthUserInfo>[0];
  await t.test("rechaza una cuenta nueva de Google con un correo temporal", async () => {
    await assert.rejects(handleOAuthUserInfo(ctx, {
      userInfo: { id: "google-temporal", email: "temporal@yopmail.com", name: "Perfil de prueba", emailVerified: true },
      account: { providerId: "google", accountId: "google-temporal" },
      callbackURL: "/",
    }), { body: { code: "DISPOSABLE_EMAIL", message: "Ese correo es temporal. Usá tu correo habitual." } });
    assert.equal((await db.select().from(schema.user)).length, 1);
  });

  const fromGoogle = () => handleOAuthUserInfo(ctx, {
    userInfo: { id: "google-ana", email, name: "Ana G", emailVerified: true },
    account: { providerId: "google", accountId: "google-ana" },
    callbackURL: "/",
  });
  const googleAccounts = () => db.select().from(schema.account)
    .where(and(eq(schema.account.providerId, "google"), eq(schema.account.accountId, "google-ana")));

  const signIn = (password: string) => auth.handler(new Request(new URL("/api/auth/sign-in/email", origin), {
    method: "POST", headers: { origin, "content-type": "application/json" }, body: JSON.stringify({ email, password }),
  }));
  const accountsOf = (userId: string) => db.select().from(schema.account).where(eq(schema.account.userId, userId));
  const cookie = signup.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
  const sessionOf = (value: string) => auth.api.getSession({ headers: new Headers({ cookie: value }) });
  await db.insert(schema.pushSubscription).values({ id: "aviso", userId: ana.id, endpoint: "https://push.example.test/1", p256dh: "p", auth: "a", origin });
  assert.equal((await sessionOf(cookie))?.user.id, ana.id);

  await t.test("si Google no confirmó el mail, no se une ni se borra nada", async () => {
    // El callback lo convierte en ?error=account_not_linked
    const rejected = await handleOAuthUserInfo(ctx, {
      userInfo: { id: "google-ajeno", email, name: "Otra", emailVerified: false },
      account: { providerId: "google", accountId: "google-ajeno" },
      callbackURL: "/",
    });
    assert.equal(rejected.error, "account not linked");
    assert.equal(rejected.data, null);
    assert.deepEqual((await accountsOf(ana.id)).map((a) => a.providerId), ["credential"]);
    assert.equal((await sessionOf(cookie))?.user.id, ana.id);
    assert.equal((await db.select().from(schema.user)).length, 1);
  });

  await t.test("con el mail sin confirmar entra a la misma cuenta, y lo que había para entrar deja de servir", async () => {
    const linked = await fromGoogle();
    assert.equal(linked.error, null);
    assert.equal(linked.data?.user.id, ana.id);
    assert.deepEqual((await accountsOf(ana.id)).map((a) => a.providerId), ["google"]);
    const [after] = await db.select().from(schema.user).where(eq(schema.user.id, ana.id));
    assert.equal(after.emailVerified, true);
    assert.equal((await db.select().from(schema.user)).length, 1);
    // Ni la sesión vieja ni la contraseña vieja ni los avisos de otro dispositivo
    assert.equal(await sessionOf(cookie), null);
    assert.notEqual((await signIn(password)).status, 200);
    assert.equal((await db.select().from(schema.pushSubscription)).length, 0);
    // La sesión nueva, la de Google, sí
    const sessions = await db.select().from(schema.session).where(eq(schema.session.userId, ana.id));
    assert.deepEqual(sessions.map((s) => s.token), [linked.data?.session.token]);
  });

  await t.test("volver a entrar con Google no cierra las otras sesiones", async () => {
    assert.equal((await fromGoogle()).error, null);
    assert.equal((await db.select().from(schema.session).where(eq(schema.session.userId, ana.id))).length, 2);
    assert.equal((await googleAccounts()).length, 1);
  });

  await t.test("con el mail ya confirmado se une sin borrar la contraseña", async () => {
    await auth.handler(new Request(new URL("/api/auth/sign-up/email", origin), {
      method: "POST", headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ name: "Beto", email: "beto@example.test", password }),
    }));
    const [beto] = await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.email, "beto@example.test")).returning();
    const linked = await handleOAuthUserInfo(ctx, {
      userInfo: { id: "google-beto", email: "beto@example.test", name: "Beto G", emailVerified: true },
      account: { providerId: "google", accountId: "google-beto" },
      callbackURL: "/",
    });
    assert.equal(linked.data?.user.id, beto.id);
    assert.deepEqual((await accountsOf(beto.id)).map((a) => a.providerId).sort(), ["credential", "google"]);
    assert.equal((await db.select().from(schema.session).where(eq(schema.session.userId, beto.id))).length, 2);
  });
});
