import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import { browserKind, logGoogleFailures } from "./googleFailures.js";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";

test("el navegador se anota a grandes rasgos", () => {
  assert.equal(browserKind(ANDROID), "Android, Chrome");
  assert.equal(browserKind(`${ANDROID} Instagram 350.0`), "Android, dentro de otra app");
  assert.equal(browserKind(`${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1`), "iPhone, Safari");
  assert.equal(browserKind(`${IPHONE} CriOS/130.0 Mobile/15E148 Safari/604.1`), "iPhone, Chrome");
  assert.equal(browserKind(`${IPHONE} Mobile/15E148`), "iPhone, app instalada");
  assert.equal(browserKind(""), "compu u otro, otro");
});

test("las fallas se anotan sin datos de la persona; entrar bien o cancelar, no", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const app = new Hono().use("*", logGoogleFailures).get("/", (c) => c.redirect(c.req.query("a")!));
  const back = (to: string) => app.request(`/?a=${encodeURIComponent(to)}`, { headers: {
    "user-agent": ANDROID, cookie: "__Secure-better-auth.state=secreto", "x-forwarded-for": "203.0.113.9",
  } });

  await back("/");
  await back("/entrar?error=access_denied");
  assert.equal(warn.mock.callCount(), 0);

  await back("/entrar?error=state_mismatch");
  await back(`/entrar?error=${encodeURIComponent("falso\nrenglón")}`);
  const lines = warn.mock.calls.map((call) => String(call.arguments[0]));
  assert.deepEqual(lines, [
    "Entrar con Google falló: state_mismatch | navegador: Android, Chrome | cookie del intento: sí | sesión abierta: no",
    "Entrar con Google falló: otro | navegador: Android, Chrome | cookie del intento: sí | sesión abierta: no",
  ]);
});

test("un intento que ya se usó o venció vuelve a Entrar con el motivo", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-google-vencido-"));
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: "http://localhost:3001", SMTP_URL: "",
    BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-google-qule", GOOGLE_CLIENT_ID: "id-de-prueba", GOOGLE_CLIENT_SECRET: "secreto-de-prueba",
  });
  const { closeDb, runMigrations } = await import("./db/index.js");
  t.after(async () => {
    try {
      await closeDb();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const app = new Hono().use("*", logGoogleFailures).all("*", (c) => auth.handler(c.req.raw));
  const warn = t.mock.method(console, "warn", () => {});
  const res = await app.request("http://localhost:3001/api/auth/callback/google?code=x&state=vencido");
  assert.equal(res.headers.get("location"), "http://localhost:3001/entrar?error=state_mismatch");
  assert.ok(warn.mock.calls.some((call) => String(call.arguments[0]).startsWith("Entrar con Google falló: state_mismatch")));
});
