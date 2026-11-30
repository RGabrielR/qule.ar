import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import { canonicalRedirect } from "./security.js";

// Entrar con Google fallaba al volver ("State not persisted correctly") cuando la cookie del intento no llegaba.
// Dos causas que se arreglan del lado del server: entrar por http (el navegador descarta las cookies seguras) y
// tardar más de 5 minutos en Google. La tercera, tocar dos veces el botón, se traba en pages/Login.tsx.

test("por http o por otra dirección se va al dominio principal con https", async () => {
  const app = new Hono().use("*", canonicalRedirect("https://qule.ar")).all("*", (c) => c.text("ok"));
  const get = (url: string, headers: Record<string, string>, method = "GET") =>
    app.request(url, { method, headers, redirect: "manual" });

  const http = await get("http://qule.ar/entrar?x=1", { host: "qule.ar", "x-forwarded-proto": "http" });
  assert.equal(http.status, 301);
  assert.equal(http.headers.get("location"), "https://qule.ar/entrar?x=1");

  const post = await get("http://qule.ar/api/auth/sign-in/social", { host: "qule.ar", "x-forwarded-proto": "http" }, "POST");
  assert.equal(post.status, 308);

  const www = await get("https://www.qule.ar/cerca", { host: "www.qule.ar", "x-forwarded-proto": "https" });
  assert.equal(www.headers.get("location"), "https://qule.ar/cerca");

  // Por https, o si el proxy no avisa por dónde entraron, sigue de largo
  assert.equal((await get("https://qule.ar/", { host: "qule.ar", "x-forwarded-proto": "https" })).status, 200);
  assert.equal((await get("https://qule.ar/", { host: "qule.ar" })).status, 200);
  // En localhost y en desarrollo (APP_URL con http) nunca redirige
  assert.equal((await get("http://localhost:3001/", { host: "localhost:3001", "x-forwarded-proto": "http" })).status, 200);
  const dev = new Hono().use("*", canonicalRedirect("http://localhost:5173")).all("*", (c) => c.text("ok"));
  assert.equal((await dev.request("http://otro/", { headers: { host: "otro", "x-forwarded-proto": "http" } })).status, 200);
});

test("la cookie del intento con Google dura lo mismo que el intento guardado (10 minutos)", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-google-cookie-"));
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: "http://localhost:3001", SMTP_URL: "",
    BETTER_AUTH_SECRET: "clave-local-de-pruebas-de-google-qule", GOOGLE_CLIENT_ID: "id-de-prueba", GOOGLE_CLIENT_SECRET: "secreto-de-prueba",
  });
  const { closeDb } = await import("./db/index.js");
  t.after(async () => {
    try {
      await closeDb();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  const { auth } = await import("./auth.js");
  const ctx = await auth.$context;
  assert.equal(ctx.createAuthCookie("state", { maxAge: 300 }).attributes.maxAge, 600);
});
