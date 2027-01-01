// Staging se reconoce por la dirección: la app de verdad nunca tiene que salir con el nombre ni el ícono de prueba.
import assert from "node:assert/strict";
import { test } from "node:test";
import { APP_NAME, appShortName, appTitle, isStaging, webManifest } from "./brand.js";

test("solo las direcciones que empiezan con staging son de staging", () => {
  for (const url of ["https://staging-10-0-0-1.sslip.io", "https://staging.example.com/", "https://staging-prueba.example"]) {
    assert.equal(isStaging(url), true, url);
  }
  for (const url of ["https://qule.ar", "https://www.qule.ar/staging", "http://localhost:5173", "http://127.0.0.1:3001", "https://stagingx.example", "", "staging-sin-https"]) {
    assert.equal(isStaging(url), false, url);
  }
});

test("el manifest de staging lleva su nombre y sus íconos, y el de producción queda igual", () => {
  const production = webManifest();
  assert.equal(production.name, APP_NAME);
  assert.equal(production.short_name, APP_NAME);
  assert.deepEqual(production.icons.map((i) => i.src), ["/icon-192.png", "/icon-512.png", "/icon-maskable-512.png"]);

  const staging = webManifest(true);
  assert.equal(staging.name, appTitle(true));
  assert.equal(staging.short_name, appShortName(true));
  assert.match(staging.name, /staging$/);
  assert.ok(staging.icons.every((i) => i.src.endsWith("?v=staging")));
});
