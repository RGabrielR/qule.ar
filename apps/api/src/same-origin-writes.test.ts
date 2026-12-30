import assert from "node:assert/strict";
import test from "node:test";
import { Hono } from "hono";
import { sameOriginWrites } from "./security.js";

function send(appUrl: string, method: string, headers: Record<string, string> = {}) {
  const app = new Hono();
  app.use("/api/*", sameOriginWrites(appUrl));
  app.all("/api/x", (c) => c.json({ ok: true }));
  return app.request("/api/x", { method, headers });
}
const PROD = "https://qule.ar";

test("la app puede cambiar cosas", async () => {
  for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
    const res = await send(PROD, method, { origin: PROD, "sec-fetch-site": "same-origin" });
    assert.equal(res.status, 200, method);
  }
});

test("un subdominio, otro sitio o un origen oculto no pueden", async () => {
  const others = ["https://prueba.qule.ar", "https://otro.example", "http://qule.ar", "https://qule.ar.otro.example", "https://qule.ar:8443", "null", ""];
  for (const origin of others) {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      assert.equal((await send(PROD, method, { origin })).status, 403, `${method} ${origin}`);
    }
  }
});

test("sin Origin decide Sec-Fetch-Site, y sin ninguno de los dos pasa", async () => {
  assert.equal((await send(PROD, "POST", { "sec-fetch-site": "same-site" })).status, 403);
  assert.equal((await send(PROD, "POST", { "sec-fetch-site": "cross-site" })).status, 403);
  assert.equal((await send(PROD, "POST", { "sec-fetch-site": "same-origin" })).status, 200);
  assert.equal((await send(PROD, "POST")).status, 200);
});

test("leer sigue abierto, y en desarrollo no se controla", async () => {
  assert.equal((await send(PROD, "GET", { origin: "https://prueba.qule.ar" })).status, 200);
  assert.equal((await send("http://localhost:5173", "POST", { origin: "http://192.168.0.5:5173" })).status, 200);
});
