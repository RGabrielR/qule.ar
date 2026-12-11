import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

/**
 * Gente trae de Postgres una cantidad fija de personas y las ordena en memoria. Tienen que ser las más cercanas,
 * no las que entraron más recientemente: si no, alguien cerca pero menos activo no aparece (issue #404).
 * Acá el tope es 3 para probarlo con pocos perfiles.
 */

const dataDir = await mkdtemp(path.join(tmpdir(), "qule-cercania-"));
process.env.DATA_DIR = dataDir;
process.env.DATA_KEY ??= randomBytes(32).toString("base64");
process.env.NEARBY_CANDIDATES = "3";

const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
const { nearbyPage, parseNearbyFilters } = await import("./routes/nearby.js");

const ME = { userId: "me", cellLat: -34.6, cellLng: -58.4, showDistance: true };
const now = Date.now();
const people = [
  // Cerca, pero entraron hace días
  { id: "cerca1", lat: -34.61, lng: -58.41, seenDaysAgo: 5 },
  { id: "cerca2", lat: -34.62, lng: -58.39, seenDaysAgo: 6 },
  { id: "cerca3", lat: -34.6, lng: -58.43, seenDaysAgo: 7 },
  // Lejos, recién conectados
  { id: "lejos1", lat: -31.4, lng: -64.18, seenDaysAgo: 0 },
  { id: "lejos2", lat: -32.95, lng: -60.65, seenDaysAgo: 0 },
  { id: "lejos3", lat: -24.78, lng: -65.41, seenDaysAgo: 0 },
];

before(async () => {
  await runMigrations();
  await db.insert(schema.user).values(["me", ...people.map((p) => p.id)].map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  await db.insert(schema.profile).values([
    { userId: "me", displayName: "Yo", birthdate: "1990-05-05", cellLat: ME.cellLat, cellLng: ME.cellLng },
    ...people.map((p) => ({
      userId: p.id, displayName: p.id, birthdate: "1990-01-01", cellLat: p.lat, cellLng: p.lng,
      lastSeenAt: new Date(now - p.seenDaysAgo * 86_400_000),
    })),
  ]);
});

after(async () => {
  await closeDb();
  await rm(dataDir, { recursive: true, force: true });
});

test("con ubicación, Gente trae a quien está más cerca aunque haya entrado hace días", async () => {
  const got = await nearbyPage(ME, parseNearbyFilters({}));
  assert.deepEqual(got.people.map((p) => p.id).sort(), ["cerca1", "cerca2", "cerca3"]);
});

test("sin mostrar la distancia, sigue trayendo a quien entró más recientemente", async () => {
  const got = await nearbyPage({ ...ME, showDistance: false }, parseNearbyFilters({}));
  assert.deepEqual(got.people.map((p) => p.id).sort(), ["lejos1", "lejos2", "lejos3"]);
});
