import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";

/**
 * Ubicación vieja (issue #507): alguien viajó, siguió usando la app y su ubicación no se actualizó. Su distancia no
 * se muestra ni se usa para ordenar o filtrar, y a esa persona Gente le pide que la actualice.
 */

const dataDir = await mkdtemp(path.join(tmpdir(), "qule-ubicacion-vieja-"));
Object.assign(process.env, { DATA_DIR: dataDir, DATABASE_URL: "", SMTP_URL: "" });
const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
const { nearbyPage, parseNearbyFilters } = await import("./routes/nearby.js");
const { inviteCandidates, parseInviteFilters } = await import("./inviteCandidates.js");
const { currentCell, hasStaleLocation, STALE_LOCATION_HOURS } = await import("./geo.js");

const HOUR = 3_600_000;
const now = Date.now();
const ago = (hours: number) => new Date(now - hours * HOUR);
const ME = { userId: "yo", cellLat: -34.6, cellLng: -58.4, showDistance: true, locationUpdatedAt: ago(0) };

before(async () => {
  await runMigrations();
  const people = [
    // Usa la app ahora, con la ubicación al día
    { id: "aldia", cellLat: -34.62, locationUpdatedAt: ago(0), lastSeenAt: ago(0) },
    // Viajó: siguió usando la app y su ubicación quedó de hace tres días, acá cerca
    { id: "viajo", cellLat: -34.601, locationUpdatedAt: ago(72), lastSeenAt: ago(0) },
    // No entra hace cinco días: su ubicación es de la última vez que estuvo
    { id: "inactiva", cellLat: -34.63, locationUpdatedAt: ago(120), lastSeenAt: ago(119) },
    // De antes de que se guardara la fecha: cuenta como al día
    { id: "sinfecha", cellLat: -34.64, locationUpdatedAt: null, lastSeenAt: ago(0) },
  ];
  await db.insert(schema.user).values(["yo", ...people.map((p) => p.id)].map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  await db.insert(schema.profile).values([
    { userId: "yo", displayName: "Yo", birthdate: "1990-01-01", cellLat: ME.cellLat, cellLng: ME.cellLng, locationUpdatedAt: ME.locationUpdatedAt },
    ...people.map((p) => ({ userId: p.id, displayName: p.id, birthdate: "1990-01-01", cellLng: -58.4, ...p })),
  ]);
  await db.insert(schema.group).values({ id: "grupo", name: "Grupo" });
});

after(async () => {
  await closeDb();
  await rm(dataDir, { recursive: true, force: true });
});

test("se considera vieja solo si usó la app un buen rato después de su última ubicación", () => {
  const limit = STALE_LOCATION_HOURS * HOUR;
  assert.equal(hasStaleLocation({ locationUpdatedAt: ago(72), lastSeenAt: ago(0) }), true);
  assert.equal(hasStaleLocation({ locationUpdatedAt: new Date(now - limit + HOUR), lastSeenAt: new Date(now) }), false);
  assert.equal(hasStaleLocation({ locationUpdatedAt: ago(120), lastSeenAt: ago(119) }), false);
  assert.equal(hasStaleLocation({ locationUpdatedAt: null, lastSeenAt: ago(0) }), false);
  const viajo = { cellLat: -34.6, cellLng: -58.4, showDistance: true, locationUpdatedAt: ago(72), lastSeenAt: ago(0) };
  assert.deepEqual([currentCell(viajo).cellLat, currentCell(viajo).cellLng], [null, null]);
});

test("Gente: quien tiene la ubicación vieja va sin distancia y al final", async () => {
  const page = await nearbyPage(ME, parseNearbyFilters({}));
  const distance = Object.fromEntries(page.people.map((p) => [p.id, p.distance]));
  assert.equal(distance.viajo, null, "no muestra los 300 m de una ubicación de hace tres días");
  assert.ok(distance.aldia && distance.inactiva && distance.sinfecha);
  assert.equal(page.people.at(-1)!.id, "viajo");
});

test("Gente: con el filtro de distancia, la ubicación vieja queda afuera", async () => {
  const page = await nearbyPage(ME, parseNearbyFilters({ maxKm: "5" }));
  assert.deepEqual(page.people.map((p) => p.id).sort(), ["aldia", "inactiva", "sinfecha"]);
});

test("Gente le avisa a quien tiene la ubicación vieja, y no a quien la tiene al día", async () => {
  assert.equal((await nearbyPage(ME, parseNearbyFilters({}))).staleLocation, false);
  assert.equal((await nearbyPage({ ...ME, locationUpdatedAt: ago(13) }, parseNearbyFilters({}))).staleLocation, true);
  assert.equal((await nearbyPage({ ...ME, locationUpdatedAt: null }, parseNearbyFilters({}))).staleLocation, false);
});

test("Invitar a un grupo: tampoco muestra la distancia de una ubicación vieja", async () => {
  const { people } = await inviteCandidates(ME, "grupo", parseInviteFilters({}));
  const distance = Object.fromEntries(people.map((p) => [p.id, p.distance]));
  assert.equal(distance.viajo, null);
  assert.ok(distance.aldia);
  assert.equal(people.at(-1)!.id, "viajo");
  assert.ok(!(await inviteCandidates(ME, "grupo", parseInviteFilters({ maxKm: "5" }))).people.some((p) => p.id === "viajo"));
});
