import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";

const dataDir = await mkdtemp(path.join(tmpdir(), "qule-invitar-"));
Object.assign(process.env, { DATA_DIR: dataDir, DATABASE_URL: "", SMTP_URL: "" });
const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
const { inviteCandidates, parseInviteFilters } = await import("./inviteCandidates.js");
const { distanceFilterKm, distanceKm, distanceLabel } = await import("./geo.js");

const me = { userId: "yo", cellLat: -34.6, cellLng: -58.4, showDistance: true };
const ids = async (query: Record<string, string> = {}, who = me) => (await inviteCandidates(who, "grupo", parseInviteFilters(query))).people.map((p) => p.id);

async function person(id: string, displayName: string, extra: Partial<typeof schema.profile.$inferInsert> = {}) {
  await db.insert(schema.user).values({ id, name: displayName, email: `${id}@example.test`, emailVerified: true });
  await db.insert(schema.profile).values({ userId: id, displayName, birthdate: "1990-01-01", cellLat: me.cellLat, cellLng: me.cellLng, lastSeenAt: new Date(2026, 0, 1), ...extra });
}

before(async () => {
  await runMigrations();
  await person("yo", "Yo");
  await db.insert(schema.group).values({ id: "grupo", name: "Grupo" });
  await person("cerca", "Martín Cerca");
  await person("lejos", "Martina Lejos", { cellLat: -34.7 });
  await person("escondida", "Marta Sin Distancia", { showDistance: false });
  await person("incognito", "Martín Incógnito", { incognito: true });
  await person("suspendida", "Marta Suspendida", { suspendedAt: new Date() });
  await person("bloqueo", "Martín Bloqueo");
  await person("bloquee", "Martín Bloqueado");
  await person("miembro", "Martín Miembro");
  await person("comodines", "100%_real");
  await person("joven", "Ana Joven", { birthdate: "2004-01-01", cellLat: -34.62 });
  await db.insert(schema.block).values([{ blockerId: "bloqueo", blockedId: "yo" }, { blockerId: "yo", blockedId: "bloquee" }]);
  await db.insert(schema.groupMember).values({ groupId: "grupo", userId: "miembro" });
  await db.insert(schema.conversation).values({ id: "c1", userA: "lejos", userB: "yo" });
  await db.insert(schema.favorite).values({ userId: "yo", favoriteId: "joven" });
  await db.insert(schema.photo).values([
    { id: "f1", userId: "lejos", key: "publica.webp", position: 0 },
    { id: "f2", userId: "cerca", key: "privada.webp", position: 0, isPrivate: true },
  ]);
});
after(async () => { await closeDb(); await rm(dataDir, { recursive: true, force: true }); });

test("la lista va de cerca a lejos y deja afuera a quien no corresponde", async () => {
  assert.deepEqual(await ids(), ["cerca", "comodines", "joven", "lejos", "escondida"]);
  assert.deepEqual((await ids({ showMembers: "1" })).includes("miembro"), true);
});

test("quien está en incógnito no aparece nunca, ni buscando su nombre entero", async () => {
  for (const q of ["", "Mar", "Martín Incógnito", "incógnito"]) assert.ok(!(await ids(q ? { q } : {})).includes("incognito"), q);
  await db.insert(schema.favorite).values({ userId: "yo", favoriteId: "incognito" });
  assert.deepEqual(await ids({ favorites: "1" }), ["joven"]);
});

test("quien apagó las invitaciones a grupos no aparece hasta que las vuelve a prender", async () => {
  const set = (groupInvites: boolean) => db.update(schema.profile).set({ groupInvites }).where(eq(schema.profile.userId, "cerca"));
  await set(false);
  assert.ok(!(await ids()).includes("cerca"));
  assert.deepEqual(await ids({ q: "Martín Cerca" }), []);
  await set(true);
  assert.ok((await ids()).includes("cerca"));
});

test("el nombre se busca con tres letras o más", async () => {
  for (const q of ["m", "ma", " ma ", "%"]) assert.throws(() => parseInviteFilters({ q }), /al menos 3 letras/, q);
  assert.deepEqual(await ids({ q: "MART" }), ["cerca", "lejos", "escondida"]);
  assert.deepEqual(await ids({ q: "%%%" }), []); // los comodines de la base no valen como letras
  assert.deepEqual(await ids({ q: "0%_" }), ["comodines"]);
  assert.equal((await ids({ q: "  " })).length, 5);
});

test("la distancia se filtra por el tramo que se muestra, nunca por el número exacto", async () => {
  const at = async (km: number) => {
    await db.update(schema.profile).set({ cellLat: me.cellLat + km / 111.19 }).where(eq(schema.profile.userId, "lejos"));
    return distanceKm(me.cellLat, me.cellLng, me.cellLat + km / 111.19, me.cellLng);
  };
  for (const km of [0.4, 0.9, 1.2, 1.49, 1.51, 2.4, 2.6, 5.4, 5.6, 12.4, 12.6, 24, 27, 52, 53]) {
    const real = await at(km);
    for (const max of [1, 2, 5, 10, 25, 50]) {
      assert.equal((await ids({ q: "Martina", maxKm: String(max) })).length === 1, real < distanceFilterKm(max), `${km} km (${distanceLabel(real)}) hasta ${max}`);
    }
  }
  // Un valor del medio no mide más fino: 3,1 es lo mismo que 5
  await at(4);
  for (const max of ["3.1", "4.01", "5"]) assert.deepEqual(await ids({ q: "Martina", maxKm: max }), ["lejos"]);
  // Con la distancia escondida, de cualquiera de los dos lados, el filtro no dice nada
  assert.ok(!(await ids({ maxKm: "50" })).includes("escondida"));
  assert.deepEqual(await ids({ maxKm: "50" }, { ...me, showDistance: false }), []);
  const { people } = await inviteCandidates({ ...me, showDistance: false }, "grupo", parseInviteFilters({}));
  assert.ok(people.length && people.every((p) => p.distance === null));
});

test("los demás filtros", async () => {
  assert.deepEqual(await ids({ chatted: "1" }), ["lejos"]);
  assert.deepEqual(await ids({ favorites: "1" }), ["joven"]);
  assert.deepEqual(await ids({ withPhoto: "1" }), ["lejos"]); // la foto privada no cuenta
  assert.deepEqual(await ids({ ageMax: "25" }), ["joven"]);
  assert.deepEqual(await ids({ online: "1" }), []);
});

test("llega de a una página, sin repetir ni saltear, y encuentra también a quien hace mucho que no entra", async () => {
  const rows = Array.from({ length: 3200 }, (_, i) => `masa${String(i).padStart(4, "0")}`);
  for (let i = 0; i < rows.length; i += 800) {
    const part = rows.slice(i, i + 800);
    await db.insert(schema.user).values(part.map((id) => ({ id, name: id, email: `${id}@example.test` })));
    await db.insert(schema.profile).values(part.map((id) => ({ userId: id, displayName: `Muchedumbre ${id}`, birthdate: "1990-01-01" })));
  }
  // Antes solo se miraban los 3000 perfiles más recientes
  await db.update(schema.profile).set({ lastSeenAt: new Date(2020, 0, 1) }).where(eq(schema.profile.userId, "joven"));
  assert.deepEqual(await ids({ q: "joven" }), ["joven"]);

  const seen: string[] = [];
  for (let offset = 0; offset < 180; offset += 60) {
    const page = await inviteCandidates(me, "grupo", parseInviteFilters({ q: "muchedumbre", offset: String(offset) }));
    assert.equal(page.people.length, 60);
    assert.equal(page.total, 3200);
    assert.equal(page.hasMore, true);
    seen.push(...page.people.map((p) => p.id));
  }
  assert.equal(new Set(seen).size, 180);
  const last = await inviteCandidates(me, "grupo", parseInviteFilters({ q: "muchedumbre", offset: "3180" }));
  assert.deepEqual([last.people.length, last.hasMore], [20, false]);
});
