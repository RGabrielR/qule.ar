import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import { browserKind, logGoogleLogin } from "./googleLogin.js";

const ANDROID = "Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)";

test("el navegador se anota a grandes rasgos", () => {
  assert.equal(browserKind(ANDROID), "Android, Chrome");
  assert.equal(browserKind(`${ANDROID} Instagram 350.0`), "Android, dentro de otra app");
  assert.equal(browserKind(`${IPHONE} Version/18.0 Mobile/15E148 Safari/604.1`), "iPhone, Safari");
  assert.equal(browserKind(`${IPHONE} CriOS/130.0 Mobile/15E148 Safari/604.1`), "iPhone, Chrome");
  assert.equal(browserKind(`${IPHONE} Mobile/15E148`), "iPhone, app instalada u otra app");
  assert.equal(browserKind(""), "compu u otro, otro");
});

test("se anota cómo falló cada intento, sin datos de la persona", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-google-fallas-"));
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
  const app = new Hono().use("*", logGoogleLogin).all("*", (c) => auth.handler(c.req.raw));
  const lines: string[] = [];
  for (const method of ["log", "warn"] as const) {
    t.mock.method(console, method, (line: unknown) => { if (String(line).startsWith("Google ")) lines.push(String(line)); });
  }
  t.mock.method(console, "error", () => {});

  const start = async () => {
    const res = await app.request("http://localhost:3001/api/auth/sign-in/social", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:3001", "user-agent": ANDROID },
      body: JSON.stringify({ provider: "google", callbackURL: "/", errorCallbackURL: "/entrar" }),
    });
    const { url } = await res.json() as { url: string };
    return { state: new URL(url).searchParams.get("state")!, cookie: res.headers.get("set-cookie")!.split(";")[0] };
  };
  const back = async (state: string, cookie = "", extra = "&code=x") => {
    lines.length = 0;
    const res = await app.request(`http://localhost:3001/api/auth/callback/google?state=${state}${extra}`, {
      headers: { "user-agent": ANDROID, cookie, "x-forwarded-for": "203.0.113.9" },
    });
    return new URL(res.headers.get("location")!, "http://localhost:3001");
  };

  const first = await start();
  const second = await start();
  assert.deepEqual(lines, ["Google empezó | navegador: Android, Chrome", "Google empezó | navegador: Android, Chrome"]);

  // Empezó en un navegador y volvió en otro
  const elsewhere = await back(first.state);
  assert.equal(elsewhere.pathname, "/entrar");
  assert.equal(elsewhere.searchParams.get("error"), "state_mismatch");
  assert.deepEqual(lines, ["Google falló: state_mismatch | navegador: Android, Chrome | intento: vigente | cookie: no | sesión abierta: no"]);

  // Empezó dos veces y terminó la primera
  await back(first.state, second.cookie);
  assert.deepEqual(lines, ["Google falló: state_mismatch | navegador: Android, Chrome | intento: vigente | cookie: de otro intento | sesión abierta: no"]);

  // La firma de la cookie no coincide
  await back(first.state, `${first.cookie.split(".").slice(0, 2).join(".")}.firma-falsa`);
  assert.deepEqual(lines, ["Google falló: state_mismatch | navegador: Android, Chrome | intento: vigente | cookie: igual | sesión abierta: no"]);

  // Con la cookie bien, cancelar no es una falla y usa el intento
  assert.equal((await back(second.state, second.cookie, "&error=access_denied")).searchParams.get("error"), "access_denied");
  assert.deepEqual(lines, []);

  // El intento ya se usó: vuelve a Entrar con el motivo
  const used = await back(second.state, second.cookie);
  assert.equal(used.pathname, "/entrar");
  assert.equal(used.searchParams.get("error"), "state_mismatch");
  assert.deepEqual(lines, ["Google falló: state_mismatch | navegador: Android, Chrome | intento: vencido o usado | cookie: igual | sesión abierta: no"]);

  // El motivo lo puede escribir cualquiera en la dirección: no puede sumar renglones al registro
  const third = await start();
  await back(third.state, third.cookie, `&error=${encodeURIComponent("falso\nrenglón")}`);
  assert.deepEqual(lines, ["Google falló: otro | navegador: Android, Chrome | intento: vigente | cookie: igual | sesión abierta: no"]);
});

test("entrar bien queda anotado", async (t) => {
  const log = t.mock.method(console, "log", () => {});
  await new Hono().use("*", logGoogleLogin).get("*", (c) => c.redirect("/")).request("/", { headers: { "user-agent": ANDROID } });
  assert.deepEqual(log.mock.calls.map((call) => call.arguments[0]), ["Google entró | navegador: Android, Chrome"]);
});
