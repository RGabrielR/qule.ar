import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

test("el registro pide el chequeo anti-bots y bloquea la app hasta confirmar el mail", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-registro-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: origin, SMTP_URL: "",
    VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-registro-qule",
    SIGNUP_POW_BITS: "8", EMAIL_VERIFY_SINCE: "2020-01-01T00:00:00Z",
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
  const { meRoutes } = await import("./routes/me.js");
  const { nearbyRoutes } = await import("./routes/nearby.js");
  const { solve } = await import("./botCheck.js");
  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", meRoutes);
  app.route("/api", nearbyRoutes);

  const signUp = (email: string, headers: Record<string, string> = {}) =>
    app.request(new URL("/api/auth/sign-up/email", origin), {
      method: "POST",
      headers: { origin, "content-type": "application/json", ...headers },
      body: JSON.stringify({ name: "Ana", email, password: "una frase sintética de prueba", callbackURL: "/" }),
    });
  const challenge = async () => {
    const r = await app.request(new URL("/api/signup-challenge", origin));
    return (await r.json()) as { challenge: string; bits: number };
  };

  // Sin resolver el desafío no se crea nada
  const bot = await signUp("bot@example.test");
  assert.equal(bot.status, 400);
  assert.equal((await bot.json() as { code: string }).code, "BOT_CHECK");
  // Con el campo trampa completo, tampoco
  const c0 = await challenge();
  const trap = await signUp("trampa@example.test", { "x-qule-desafio": `${c0.challenge}:${solve(c0.challenge, c0.bits)}`, "x-qule-trampa": "hola" });
  assert.equal(trap.status, 400);
  assert.equal((await db.select().from(schema.user)).length, 0);

  // Cada dominio temporal se rechaza aunque el desafío sea válido.
  for (const email of ["ana@YOPMAIL.COM", "ana@sub.yopmail.fr", "ana@mailinator.com"]) {
    const c = await challenge();
    const disposable = await signUp(email, { "x-qule-desafio": `${c.challenge}:${solve(c.challenge, c.bits)}` });
    assert.equal(disposable.status, 400);
    const error = await disposable.json() as { code: string; message: string };
    assert.equal(error.code, "DISPOSABLE_EMAIL");
    assert.equal(error.message, "Ese correo es temporal. Usá tu correo habitual.");
  }
  assert.equal((await db.select().from(schema.user)).length, 0);
  assert.equal((await db.select().from(schema.account)).length, 0);
  assert.equal(logs.length, 0);

  // Con el desafío resuelto, sí
  const c1 = await challenge();
  assert.equal(c1.bits, 8);
  const solution = `${c1.challenge}:${solve(c1.challenge, c1.bits)}`;
  const ok = await signUp("ana@example.test", { "x-qule-desafio": solution });
  assert.equal(ok.status, 200, await ok.clone().text());
  // La misma solución no sirve dos veces
  const again = await signUp("otra@example.test", { "x-qule-desafio": solution });
  assert.equal((await again.json() as { code: string }).code, "BOT_CHECK_EXPIRED");

  const cookie = ok.headers.getSetCookie().map((v) => v.split(";", 1)[0]).join("; ");
  const request = (path: string, init?: RequestInit) =>
    app.request(new URL(path, origin), { ...init, headers: { origin, cookie, "content-type": "application/json" } });
  const me = async () => {
    const r = await request("/api/me");
    assert.equal(r.status, 200);
    return (await r.json()) as { user: { emailVerified: boolean; listed: boolean }; profile: unknown; photos: unknown[]; albums: unknown[] };
  };
  const createProfile = () => request("/api/me/profile", {
    method: "PUT",
    body: JSON.stringify({ displayName: "Ana", birthdate: "1990-01-01", acceptTerms: true }),
  });
  const before = await me();
  assert.equal(before.user.emailVerified, false);
  assert.equal(before.user.listed, false);
  assert.equal(before.profile, null);
  assert.deepEqual(before.photos, []);
  assert.deepEqual(before.albums, []);
  for (const response of await Promise.all([createProfile(), request("/api/nearby"), request("/api/files/foto.jpg")])) {
    assert.equal(response.status, 403);
    assert.equal(await response.text(), "Confirmá tu mail primero");
  }

  // Llega el mail para confirmar, y el link confirma la cuenta
  await new Promise((r) => setTimeout(r, 50));
  const mail = logs.find((l) => l.includes("Confirmá tu mail"));
  assert.ok(mail, "no se mandó el mail para confirmar");
  const link = /https?:\/\/\S+verify-email\S+/.exec(mail)![0];
  const verified = await app.request(new URL(link), { headers: { origin } });
  assert.ok([200, 302].includes(verified.status), String(verified.status));
  const [row] = await db.select().from(schema.user).where(eq(schema.user.email, "ana@example.test"));
  assert.equal(row.emailVerified, true);
  assert.equal((await me()).user.listed, true);
  // Un año imposible (alguien de 243 años) no se acepta
  const typo = await request("/api/me/profile", { method: "PUT", body: JSON.stringify({ displayName: "Ana", birthdate: "1782-01-01", acceptTerms: true }) });
  assert.equal(typo.status, 400);
  assert.equal(await typo.text(), "Revisá el año de tu fecha de nacimiento");
  const profile = await createProfile();
  assert.equal(profile.status, 200, await profile.clone().text());
  assert.ok((await me()).profile);

  // La fecha de nacimiento queda fija. Solo una imposible, de una cuenta de antes del tope, se corrige, y una vez
  const fixBirthdate = (birthdate?: string) => request("/api/me/birthdate", { method: "PUT", body: JSON.stringify({ birthdate }) });
  const stored = async () => (await db.select().from(schema.profile).where(eq(schema.profile.userId, row.id)))[0]!.birthdate;
  assert.equal((await fixBirthdate("1980-01-01")).status, 409);
  assert.equal(await stored(), "1990-01-01");
  await db.update(schema.profile).set({ birthdate: "0199-01-01" }).where(eq(schema.profile.userId, row.id));
  for (const [birthdate, status] of [[undefined, 400], ["1782-01-01", 400], [`${new Date().getFullYear() + 2}-01-01`, 400]] as const) {
    assert.equal((await fixBirthdate(birthdate)).status, status);
    assert.equal(await stored(), "0199-01-01");
  }
  // Editar el perfil no es otra forma de cambiarla
  assert.equal((await createProfile()).status, 200);
  assert.equal(await stored(), "0199-01-01");
  assert.deepEqual((await Promise.all([fixBirthdate("1998-01-01"), fixBirthdate("1997-01-01")])).map((r) => r.status).sort(), [200, 409]);
  assert.equal((await fixBirthdate("1985-01-01")).status, 409);
  assert.match(await stored(), /^199[78]-01-01$/);

  // Si la fecha nueva da menos de 18, se cierra la corrección para esa cuenta y le llega un solo reporte a Moderación
  await db.update(schema.profile).set({ birthdate: "0199-01-01" }).where(eq(schema.profile.userId, row.id));
  const underage = `${new Date().getFullYear() - 16}-01-01`;
  assert.deepEqual((await Promise.all([fixBirthdate(underage), fixBirthdate(underage)])).map((r) => r.status).sort(), [403, 409]);
  assert.equal((await fixBirthdate("1990-01-01")).status, 409);
  assert.equal(await stored(), "0199-01-01");
  const alerts = await db.select().from(schema.report).where(eq(schema.report.targetUserId, row.id));
  assert.deepEqual(alerts.map((r) => [r.reason, r.status, r.reporterId]), [["menor de edad", "open", null]]);
  assert.match(alerts[0]!.details!, /^Alerta automática: al corregir una edad imposible, puso una fecha que da 1[56] años\.$/);
  // Aunque Moderación la descarte, la corrección sigue cerrada
  await db.update(schema.report).set({ status: "dismissed" }).where(eq(schema.report.id, alerts[0]!.id));
  assert.equal((await fixBirthdate("1990-01-01")).status, 409);
  assert.equal((await request("/api/nearby")).status, 200);
  assert.equal((await request("/api/files/foto.jpg")).status, 404);
});
