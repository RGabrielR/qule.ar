import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { eq, inArray } from "drizzle-orm";

/**
 * La grilla de Cerca filtra y ordena en Postgres (routes/nearby.ts). Esta prueba arma miles de perfiles al azar
 * y compara cada página con la cuenta hecha a mano en JavaScript, como se hacía antes: mismos filtros, bloqueos,
 * ocultos por reportes, incógnito, suspendidos, distancia escondida, fotos privadas y paginación.
 */

const dataDir = await mkdtemp(path.join(tmpdir(), "qule-nearby-"));
process.env.DATA_DIR = dataDir;
process.env.DATA_KEY ??= randomBytes(32).toString("base64");

const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
const { chatPeopleMatching, nearbyPage, parseNearbyFilters } = await import("./routes/nearby.js");
const { forgetUnlisted } = await import("./verification.js");
const { ageFrom, imageUrl, thumbUrl } = await import("./lib.js");
const { boundingBox, distanceFilterKm, distanceKm, distanceLabel, visibleKm } = await import("./geo.js");
const { REPORT_REASONS } = await import("./moderation.js");

// Azar con semilla: la prueba siempre arma los mismos datos
let seed = 42;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)];
const some = <T>(xs: readonly T[]) => xs.filter(() => rand() < 0.3);
const maybe = <T>(x: T, p = 0.8) => (rand() < p ? x : null);

const BODY = ["delgado", "atletico", "promedio", "grande"];
const POS = ["activo", "pasivo", "versatil"];
const REL = ["soltero", "pareja", "abierta"];
const TRIBES = ["oso", "nutria", "twink", "geek", "deportista"];
const LOOKING = ["chat", "amistad", "citas", "ya"];
const N = 1500;
const ME = "me";

before(async () => {
  await runMigrations();
  const ids = Array.from({ length: N }, (_, i) => `u${i}`);
  await db.insert(schema.user).values([ME, ...ids].map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  const now = Date.now();
  await db.insert(schema.profile).values([
    { userId: ME, displayName: "Yo", birthdate: "1990-05-05", cellLat: -34.6, cellLng: -58.4 },
    ...ids.map((id, i) => {
      const y = 1950 + Math.floor(rand() * 57);
      const m = 1 + Math.floor(rand() * 12);
      const d = 1 + Math.floor(rand() * 28);
      const located = rand() < 0.85;
      return {
        userId: id,
        displayName: `Persona ${i}`,
        birthdate: `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`,
        heightCm: maybe(150 + Math.floor(rand() * 50)),
        weightKg: maybe(50 + Math.floor(rand() * 60)),
        bodyType: maybe(pick(BODY)),
        position: maybe(pick(POS)),
        relationship: maybe(pick(REL)),
        zodiacSign: (["geminis", "piscis", null] as const)[i % 3],
        hasPlace: maybe(pick(["si", "no"]), 0.6),
        tribes: some(TRIBES),
        lookingFor: some(LOOKING),
        kinks: i % 5 === 0 ? ["BDSM", "Voyeur"] : i % 7 === 0 ? ["Edging"] : [],
        // Varias personas en la misma celda, para que se desempate por última vez visto
        cellLat: located ? -34.6 + Math.floor(rand() * 40) * 0.05 : null,
        cellLng: located ? -58.4 + Math.floor(rand() * 40) * 0.05 : null,
        showDistance: rand() < 0.9,
        incognito: rand() < 0.05,
        suspendedAt: rand() < 0.03 ? new Date() : null,
        lastSeenAt: new Date(now - i * 60_000 - Math.floor(rand() * 30_000)),
      };
    }),
  ]);
  const photos = ids.flatMap((id) => {
    const r = rand();
    if (r < 0.2) return []; // sin fotos
    if (r < 0.3) return [{ id: `${id}-p`, userId: id, key: `${id}-privada.jpg`, position: 0, isPrivate: true }];
    return [
      // Algunas hechas con IA, para que la grilla tenga que mandar la marca de la primera foto pública
      { id: `${id}-a`, userId: id, key: `${id}-a.jpg`, position: 1, isPrivate: false, ai: r < 0.45 ? "generated" : null },
      { id: `${id}-b`, userId: id, key: `${id}-b.jpg`, position: 0, isPrivate: rand() < 0.3, ai: r > 0.85 ? "generated" : r > 0.75 ? "edited" : null },
    ];
  });
  await db.insert(schema.photo).values(photos);
  await db.insert(schema.block).values([
    ...ids.slice(3, 23).map((id) => ({ blockerId: ME, blockedId: id })),
    ...ids.slice(40, 60).map((id) => ({ blockerId: id, blockedId: ME })),
    { blockerId: "u100", blockedId: "u101" }, // bloqueo entre otros: no afecta mi grilla
  ]);
  await db.insert(schema.favorite).values(ids.filter((_, i) => i % 37 === 0).map((id) => ({ userId: ME, favoriteId: id })));
  await db.update(schema.profile).set({ incognito: false, suspendedAt: null }).where(inArray(schema.profile.userId, ["u700", "u800"]));
  // u700 tiene 3 reportes urgentes de personas distintas (se oculta); u800 solo 2 (no se oculta)
  const urgent = REPORT_REASONS[0];
  await db.insert(schema.report).values([
    ...["u200", "u201", "u202"].map((r, i) => ({ id: `r700-${i}`, reporterId: r, targetUserId: "u700", reason: urgent })),
    ...["u200", "u201"].map((r, i) => ({ id: `r800-${i}`, reporterId: r, targetUserId: "u800", reason: urgent })),
  ]);
});

after(async () => {
  await closeDb();
  await rm(dataDir, { recursive: true, force: true });
});

/** Cómo se calculaba la grilla antes: todo el perfil a memoria y filtros en JavaScript. */
async function reference(me: { userId: string; cellLat: number | null; cellLng: number | null; showDistance: boolean }, q: Record<string, string>) {
  const f = parseNearbyFilters(q);
  const all = await db.select().from(schema.profile);
  const blocks = await db.select().from(schema.block);
  const blocked = new Set(blocks.flatMap((b) => (b.blockerId === me.userId ? [b.blockedId] : b.blockedId === me.userId ? [b.blockerId] : [])));
  const favs = new Set((await db.select().from(schema.favorite)).filter((x) => x.userId === me.userId).map((x) => x.favoriteId));
  const photos = (await db.select().from(schema.photo)).filter((p) => !p.isPrivate).sort((a, b) => a.position - b.position);
  const first = new Map<string, string>();
  const firstAi = new Map<string, string | null>();
  for (const p of photos) if (!first.has(p.userId)) first.set(p.userId, p.key), firstAi.set(p.userId, p.ai);
  const anyOf = (w: string[], v: string | null) => !w.length || (v != null && w.includes(v));
  const overlap = (w: string[], vs: string[]) => !w.length || vs.some((v) => w.includes(v));
  const inRange = (v: number | null, min?: number, max?: number) =>
    (min == null && max == null) || (v != null && (min == null || v >= min) && (max == null || v <= max));
  const list = all
    .filter((p) => p.userId !== me.userId && !p.incognito && !p.suspendedAt && !blocked.has(p.userId) && p.userId !== "u700")
    .filter((p) => !f.favorites || favs.has(p.userId))
    .map((p) => ({ p, km: visibleKm(me, p), age: ageFrom(p.birthdate) }))
    // Distancia máxima: solo si yo tengo ubicación y muestro la mía; con el filtro, sin distancia visible no se aparece
    .filter(({ km }) => f.maxKm == null || me.cellLat == null || !me.showDistance || (km != null && km < distanceFilterKm(f.maxKm)))
    .filter(({ p, age }) =>
      inRange(age, f.ageMin, f.ageMax) && inRange(p.heightCm, f.heightMin, f.heightMax) && inRange(p.weightKg, f.weightMin, f.weightMax) &&
      anyOf(f.bodyType, p.bodyType) && anyOf(f.position, p.position) && anyOf(f.relationship, p.relationship) &&
      anyOf(f.hasPlace, p.hasPlace) && anyOf(f.zodiacSign, p.zodiacSign) &&
      overlap(f.tribes, p.tribes) && overlap(f.lookingFor, p.lookingFor) && overlap(f.kinks, p.kinks) && (!f.withPhoto || first.has(p.userId)) && !f.online)
    .sort((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity) || b.p.lastSeenAt.getTime() - a.p.lastSeenAt.getTime() ||
      (a.p.userId < b.p.userId ? -1 : a.p.userId > b.p.userId ? 1 : 0));
  const page = list.slice(f.offset, f.offset + 60);
  return {
    hasMore: list.length > f.offset + 60,
    total: list.length,
    people: page.map(({ p, km, age }) => ({
      id: p.userId, name: p.displayName, age, photo: thumbUrl(first.get(p.userId)), coverPhoto: imageUrl(first.get(p.userId)), blur: false, photoAi: firstAi.get(p.userId) ?? null, online: false,
      recent: Date.now() - p.lastSeenAt.getTime() < 15 * 60_000, favorite: favs.has(p.userId),
      distance: km != null ? distanceLabel(km) : null,
    })),
  };
}

const CASES: Record<string, string>[] = [
  {},
  { offset: "60" },
  { offset: "600" },
  { offset: "1440" },
  { ageMin: "30", ageMax: "45" },
  { ageMin: "18", ageMax: "18" },
  { ageMax: "40", heightMin: "170", weightMax: "80" },
  { bodyType: "atletico,grande", position: "versatil" },
  { relationship: "soltero" },
  { zodiacSign: "geminis" },
  { zodiacSign: "geminis,piscis", ageMin: "30", offset: "60" },
  { hasPlace: "si" },
  { hasPlace: "no", offset: "60" },
  { hasPlace: "si,no" },
  { hasPlace: "inventado" }, // un valor que no existe se ignora: no filtra
  { hasPlace: "no", position: "activo", ageMax: "50" },
  { tribes: "oso,geek" },
  { lookingFor: "citas", tribes: "nutria" },
  { kinks: "Voyeur" },
  { kinks: "BDSM,Edging", ageMin: "30", offset: "60" },
  { withPhoto: "1" },
  { withPhoto: "1", offset: "120" },
  { favorites: "1" },
  { online: "1" },
  { bodyType: "inexistente" },
  { ageMin: "25", withPhoto: "1", lookingFor: "chat,ya", offset: "60" },
  ...["1", "2", "5", "10", "25", "50"].map((maxKm) => ({ maxKm })),
  { maxKm: "3" }, // se lleva a 5
  { maxKm: "999" }, // sin límite
  { maxKm: "25", offset: "60" },
  { maxKm: "50", ageMax: "45", withPhoto: "1" },
];

const MES = {
  "con ubicación": { userId: ME, cellLat: -34.6, cellLng: -58.4, showDistance: true },
  "sin ubicación": { userId: ME, cellLat: null, cellLng: null, showDistance: true },
  "distancia escondida": { userId: ME, cellLat: -34.6, cellLng: -58.4, showDistance: false },
};

test("acomoda los filtros raros en vez de rechazarlos y conserva el texto como valor literal", async () => {
  // Quedan guardados en el celu: un valor raro no tiene que dar error cada vez que se abre Gente
  const fixed = (q: Record<string, string>) => {
    const f = parseNearbyFilters(q);
    return { ageMin: f.ageMin, ageMax: f.ageMax, heightMin: f.heightMin, heightMax: f.heightMax, weightMin: f.weightMin, weightMax: f.weightMax };
  };
  const none = { ageMin: undefined, ageMax: undefined, heightMin: undefined, heightMax: undefined, weightMin: undefined, weightMax: undefined };
  assert.deepEqual(fixed({ ageMin: "999999999" }), { ...none, ageMin: 99 });
  assert.deepEqual(fixed({ ageMin: "16", ageMax: "300" }), { ...none, ageMin: 18, ageMax: 99 });
  assert.deepEqual(fixed({ ageMin: "40", ageMax: "30" }), { ...none, ageMin: 30, ageMax: 40 });
  assert.deepEqual(fixed({ heightMin: "210", heightMax: "150" }), { ...none, heightMin: 150, heightMax: 210 });
  assert.deepEqual(fixed({ weightMin: "80.5", weightMax: "1000" }), { ...none, weightMin: 81, weightMax: 250 });
  assert.deepEqual(fixed({ ageMin: "", heightMax: "" }), none);
  // Listas: las primeras 20 opciones, sin las de más de 60 caracteres
  assert.deepEqual(parseNearbyFilters({ tribes: `oso,${"a".repeat(61)},nutria` }).tribes, ["oso", "nutria"]);
  assert.equal(parseNearbyFilters({ position: Array(25).fill("versatil").join(",") }).position.length, 20);
  assert.equal(parseNearbyFilters({ lookingFor: "x,".repeat(100_000) }).lookingFor.length, 20);
  assert.deepEqual(parseNearbyFilters({ zodiacSign: "inventado,geminis" }).zodiacSign, ["geminis"]);
  // Lo que no es un número sí da error
  const notNumbers: Record<string, string>[] = [{ ageMin: "abc" }, { heightMax: "Infinity" }, { offset: "-1" }];
  for (const q of notNumbers) assert.throws(() => parseNearbyFilters(q));

  const id = "filtros-literales";
  await db.insert(schema.user).values({ id, name: "Ana", email: "literal@example.test", emailVerified: true });
  await db.insert(schema.profile).values({
    userId: id, displayName: "Ana", birthdate: "1990-01-01",
    bodyType: "D'Angelo", lookingFor: ["Música 100%"],
  });
  try {
    const found = await nearbyPage(MES["sin ubicación"], parseNearbyFilters({ bodyType: "D'Angelo", lookingFor: "Música 100%" }));
    assert.deepEqual(found.people.map((p) => p.id), [id]);
    const partial = await nearbyPage(MES["sin ubicación"], parseNearbyFilters({ bodyType: "D'An", lookingFor: "Música %" }));
    assert.equal(partial.total, 0);
  } finally {
    await db.delete(schema.user).where(inArray(schema.user.id, [id]));
  }
});

for (const [label, me] of Object.entries(MES)) {
  test(`grilla de Cerca igual a la cuenta en memoria (${label})`, async () => {
    for (const q of CASES) {
      const got = await nearbyPage(me, parseNearbyFilters(q));
      const want = await reference(me, q);
      assert.equal(got.hasLocation, me.cellLat != null);
      assert.deepEqual({ hasMore: got.hasMore, total: got.total, people: got.people }, want, JSON.stringify(q));
    }
  });
}

test("no aparecen bloqueos, ocultos por reportes, incógnito ni suspendidos", async () => {
  const got = await nearbyPage(MES["con ubicación"], parseNearbyFilters({ offset: "0" }));
  const seen = new Set<string>();
  for (let offset = 0; ; offset += 60) {
    const page = await nearbyPage(MES["con ubicación"], parseNearbyFilters({ offset: String(offset) }));
    for (const p of page.people) seen.add(p.id);
    if (!page.hasMore) break;
  }
  assert.equal(seen.size, got.total);
  for (const id of ["u3", "u22", "u40", "u59", "u700", ME]) assert.ok(!seen.has(id), id);
  assert.ok(seen.has("u800"), "dos reportes no alcanzan para ocultar");
});

test("Cerca permite completar una tanda y devuelve el siguiente desplazamiento", async () => {
  const me = MES["con ubicación"];
  const regular = await nearbyPage(me, parseNearbyFilters({}));
  const first = await nearbyPage(me, parseNearbyFilters({ limit: "3" }));
  const next = await nearbyPage(me, parseNearbyFilters({ offset: String(first.nextOffset), limit: "4" }));
  assert.equal(first.nextOffset, 3);
  assert.equal(next.nextOffset, 7);
  assert.deepEqual([...first.people, ...next.people], regular.people.slice(0, 7));
  assert.throws(() => parseNearbyFilters({ limit: "61" }));
});

test("tener lugar: sin filtro no deja a nadie afuera, y con los dos solo quedan quienes lo dijeron", async () => {
  const me = MES["con ubicación"];
  const all = await nearbyPage(me, parseNearbyFilters({}));
  const si = await nearbyPage(me, parseNearbyFilters({ hasPlace: "si" }));
  const no = await nearbyPage(me, parseNearbyFilters({ hasPlace: "no" }));
  const both = await nearbyPage(me, parseNearbyFilters({ hasPlace: "si,no" }));
  assert.equal(both.total, si.total + no.total);
  assert.ok(all.total > both.total, "quien no lo dijo aparece sin filtro");
});

test("una cuenta nueva aparece en Gente recién cuando confirma el mail", async () => {
  const { env } = await import("./env.js");
  const id = "sin-confirmar";
  const old = "vieja-sin-confirmar";
  await db.insert(schema.user).values([
    { id, name: "Nueva", email: "nueva@example.test", createdAt: new Date(env.EMAIL_VERIFY_SINCE.getTime() + 1000) },
    { id: old, name: "Vieja", email: "vieja@example.test", createdAt: new Date(env.EMAIL_VERIFY_SINCE.getTime() - 1000) },
  ]);
  await db.insert(schema.profile).values([
    { userId: id, displayName: "Nueva", birthdate: "1990-01-01", bodyType: "confirmar-mail" },
    { userId: old, displayName: "Vieja", birthdate: "1990-01-01", bodyType: "confirmar-mail" },
  ]);
  try {
    // Las cuentas recién creadas no están en la lista en memoria de otra prueba anterior
    forgetUnlisted();
    const q = parseNearbyFilters({ bodyType: "confirmar-mail" });
    assert.deepEqual((await nearbyPage(MES["sin ubicación"], q)).people.map((p) => p.id), [old]);
    await db.update(schema.user).set({ emailVerified: true }).where(inArray(schema.user.id, [id]));
    // En la app lo hace auth.ts al confirmar el mail
    forgetUnlisted();
    assert.deepEqual((await nearbyPage(MES["sin ubicación"], q)).people.map((p) => p.id).sort(), [id, old].sort());
  } finally {
    await db.delete(schema.user).where(inArray(schema.user.id, [id, old]));
  }
});

test("Nuevos: solo cuentas de los últimos 7 días con foto de perfil, de la más cercana a la más lejana", async () => {
  const day = 86_400_000;
  const ids = ["nueva-lejos", "nueva-cerca", "nueva-sin-foto", "nueva-foto-privada", "vieja-con-foto"];
  await db.insert(schema.user).values(ids.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  const base = { birthdate: "1990-01-01", bodyType: "pestaña-nuevos" };
  await db.insert(schema.profile).values([
    { ...base, userId: "nueva-lejos", displayName: "Lejos", cellLat: -34.6 + 1, cellLng: -58.4, createdAt: new Date(Date.now() - day) },
    { ...base, userId: "nueva-cerca", displayName: "Cerca", cellLat: -34.6, cellLng: -58.4, createdAt: new Date(Date.now() - 6 * day) },
    { ...base, userId: "nueva-sin-foto", displayName: "Sin foto", cellLat: -34.6, cellLng: -58.4 },
    { ...base, userId: "nueva-foto-privada", displayName: "Privada", cellLat: -34.6, cellLng: -58.4 },
    { ...base, userId: "vieja-con-foto", displayName: "Vieja", cellLat: -34.6, cellLng: -58.4, createdAt: new Date(Date.now() - 8 * day) },
  ]);
  await db.insert(schema.photo).values([
    { id: "nl-a", userId: "nueva-lejos", key: "nl-a.jpg", position: 0, isPrivate: false },
    { id: "nc-a", userId: "nueva-cerca", key: "nc-a.jpg", position: 0, isPrivate: false },
    { id: "np-a", userId: "nueva-foto-privada", key: "np-a.jpg", position: 0, isPrivate: true },
    { id: "vc-a", userId: "vieja-con-foto", key: "vc-a.jpg", position: 0, isPrivate: false },
  ]);
  try {
    const me = MES["con ubicación"];
    const all = await nearbyPage(me, parseNearbyFilters({ bodyType: "pestaña-nuevos" }));
    assert.equal(all.total, ids.length, "en Todos aparecen todas");
    const nuevos = await nearbyPage(me, parseNearbyFilters({ bodyType: "pestaña-nuevos", nuevos: "1" }));
    assert.deepEqual(nuevos.people.map((p) => p.id), ["nueva-cerca", "nueva-lejos"]);
    // Nuevos no es un filtro de perfil: en Mensajes no cambia nada
    assert.equal(await chatPeopleMatching(ME, parseNearbyFilters({ nuevos: "1" })), null);
  } finally {
    await db.delete(schema.user).where(inArray(schema.user.id, ids));
  }
});

test("quien no entra hace más de 14 días no aparece, salvo en Favoritos, y vuelve sola al entrar", async () => {
  const day = 86_400_000;
  const ids = ["hace-13-dias", "hace-15-dias"];
  await db.insert(schema.user).values(ids.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  await db.insert(schema.profile).values(ids.map((id, i) => ({
    userId: id, displayName: id, birthdate: "1990-01-01", bodyType: "prueba-inactivos", cellLat: -34.6, cellLng: -58.4,
    lastSeenAt: new Date(Date.now() - (i ? 15 : 13) * day),
  })));
  await db.insert(schema.favorite).values({ userId: ME, favoriteId: "hace-15-dias" });
  const seen = async (q: Record<string, string> = {}) =>
    (await nearbyPage(MES["con ubicación"], parseNearbyFilters({ bodyType: "prueba-inactivos", ...q }))).people.map((p) => p.id);
  try {
    assert.deepEqual(await seen(), ["hace-13-dias"]);
    assert.deepEqual(await seen({ favorites: "1" }), ["hace-15-dias"]);
    await db.update(schema.profile).set({ lastSeenAt: new Date() }).where(eq(schema.profile.userId, "hace-15-dias"));
    assert.deepEqual((await seen()).sort(), [...ids].sort());
  } finally {
    await db.delete(schema.user).where(inArray(schema.user.id, ids));
  }
});

test("Mensajes: de las personas con chat, solo las que cumplen los filtros de perfil", async () => {
  // Chats con algunas personas: favoritas, bloqueadas, suspendidas o en incógnito también (el chat sigue existiendo)
  const others = Array.from({ length: N }, (_, i) => `u${i}`).filter((_, i) => i % 7 === 0 || i % 37 === 0);
  await db.insert(schema.conversation).values(others.map((id) => (
    ME < id ? { id: `chat-${id}`, userA: ME, userB: id } : { id: `chat-${id}`, userA: id, userB: ME })));
  await db.insert(schema.conversation).values({ id: "chat-ajeno", userA: "u1", userB: "u2" }); // un chat entre otras personas

  const all = new Map((await db.select().from(schema.profile)).map((p) => [p.userId, p]));
  const favs = new Set((await db.select().from(schema.favorite)).filter((x) => x.userId === ME).map((x) => x.favoriteId));
  const withPhoto = new Set((await db.select().from(schema.photo)).filter((p) => !p.isPrivate).map((p) => p.userId));
  const anyOf = (w: string[], v: string | null) => !w.length || (v != null && w.includes(v));
  const overlap = (w: string[], vs: string[]) => !w.length || vs.some((v) => w.includes(v));
  const inRange = (v: number | null, min?: number, max?: number) =>
    (min == null && max == null) || (v != null && (min == null || v >= min) && (max == null || v <= max));

  assert.equal(await chatPeopleMatching(ME, parseNearbyFilters({})), null);
  assert.equal(await chatPeopleMatching(ME, parseNearbyFilters({ online: "1" })), null); // en línea se mira en la app

  for (const q of CASES.filter((q) => Object.keys(q).some((k) => k !== "offset" && k !== "online"))) {
    const f = parseNearbyFilters(q);
    const expected = others.filter((id) => {
      const p = all.get(id)!;
      return (!f.favorites || favs.has(id)) && (!f.withPhoto || withPhoto.has(id)) &&
        inRange(ageFrom(p.birthdate), f.ageMin, f.ageMax) && inRange(p.heightCm, f.heightMin, f.heightMax) &&
        inRange(p.weightKg, f.weightMin, f.weightMax) && anyOf(f.bodyType, p.bodyType) && anyOf(f.position, p.position) &&
        anyOf(f.relationship, p.relationship) && anyOf(f.hasPlace, p.hasPlace) && anyOf(f.zodiacSign, p.zodiacSign) &&
        overlap(f.tribes, p.tribes) && overlap(f.lookingFor, p.lookingFor) && overlap(f.kinks, p.kinks);
    });
    // null es "sin filtros de perfil": se ven todos los chats (pasa con un valor que no existe, como hasPlace inventado)
    const got = await chatPeopleMatching(ME, f) ?? others;
    assert.deepEqual([...got].sort(), expected.sort(), JSON.stringify(q));
  }

  // Quien oculta su edad no aparece con un filtro de edad en Mensajes: si no, achicando el rango se deduciría (#263)
  const hider = others[0];
  const age = ageFrom(all.get(hider)!.birthdate);
  const exact = parseNearbyFilters({ ageMin: String(age), ageMax: String(age) });
  assert.ok((await chatPeopleMatching(ME, exact))?.includes(hider), "con la edad visible, el rango exacto la encuentra");
  await db.update(schema.profile).set({ showAge: false }).where(eq(schema.profile.userId, hider));
  assert.ok(!(await chatPeopleMatching(ME, exact))?.includes(hider), "con la edad oculta, ningún rango la encuentra");
  assert.ok(!(await chatPeopleMatching(ME, parseNearbyFilters({ ageMin: "18", ageMax: "99" })))?.includes(hider));
  await db.update(schema.profile).set({ showAge: true }).where(eq(schema.profile.userId, hider));
});


test("distancia máxima: las paradas de la barrita y los valores raros", () => {
  const km = (v: string) => parseNearbyFilters({ maxKm: v }).maxKm;
  assert.equal(km("1"), 1);
  assert.equal(km("0"), 1);
  assert.equal(km("-4"), 1);
  assert.equal(km("3"), 5);
  assert.equal(km("10"), 10);
  assert.equal(km("11"), 25);
  assert.equal(km("50"), 50);
  assert.equal(km("51"), undefined); // sin límite
  assert.equal(km(""), undefined);
  assert.throws(() => parseNearbyFilters({ maxKm: "lejos" }));
});

test("distancia máxima: deja pasar justo a quien la ficha muestra a esa distancia o menos", async () => {
  const me = MES["con ubicación"];
  // Gente a pocas cuadras, a celdas de distancia, para que los tramos de 1 y 2 km no queden vacíos
  const near = Array.from({ length: 40 }, (_, i) => `cuadras-${i}`);
  await db.insert(schema.user).values(near.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  await db.insert(schema.profile).values(near.map((id, i) => ({
    userId: id, displayName: id, birthdate: "1990-01-01",
    cellLat: -34.6 + (Math.floor(rand() * 9) - 4) * 0.0045, cellLng: -58.4 + (Math.floor(rand() * 9) - 4) * 0.0055,
    showDistance: i % 5 !== 0,
  })));
  try {
    const all: { id: string; distance: string | null }[] = [];
    for (let offset = 0; ; offset += 60) {
      const page = await nearbyPage(me, parseNearbyFilters({ offset: String(offset) }));
      all.push(...page.people);
      if (!page.hasMore) break;
    }
    // Lo que dice la ficha, pasado a km ("a menos de 1 km" es 0)
    const shown = (label: string) => (label === "a menos de 1 km" ? 0 : label === "más de 100 km" ? 1000 : Number.parseInt(label));
    for (const max of [1, 2, 5, 10, 25, 50]) {
      const want = all.filter((p) => p.distance != null && shown(p.distance) <= max).map((p) => p.id);
      const got: string[] = [];
      for (let offset = 0; ; offset += 60) {
        const page = await nearbyPage(me, parseNearbyFilters({ maxKm: String(max), offset: String(offset) }));
        got.push(...page.people.map((p) => p.id));
        if (!page.hasMore) break;
      }
      assert.deepEqual(got, want, `hasta ${max} km`);
      if (max <= 2) assert.ok(got.length > 5, `hay gente hasta ${max} km`);
    }
  } finally {
    await db.delete(schema.user).where(inArray(schema.user.id, near));
  }
});

test("distancia máxima: quien escondió su distancia no aparece ni desaparece al mover la barrita", async () => {
  // Dos personas en mi misma celda: una muestra la distancia y la otra la escondió
  const ids = ["cerca-visible", "cerca-escondida"];
  await db.insert(schema.user).values(ids.map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  await db.insert(schema.profile).values(ids.map((id, i) => ({
    userId: id, displayName: id, birthdate: "1990-01-01", bodyType: "misma-celda",
    cellLat: -34.6, cellLng: -58.4, showDistance: i === 0,
  })));
  try {
    const me = MES["con ubicación"];
    const visible = async (q: Record<string, string>) =>
      (await nearbyPage(me, parseNearbyFilters({ bodyType: "misma-celda", ...q }))).people.map((p) => p.id);
    assert.deepEqual((await visible({})).sort(), [...ids].sort(), "sin filtro aparecen las dos");
    for (const maxKm of ["1", "2", "5", "10", "25", "50"]) {
      assert.deepEqual(await visible({ maxKm }), ["cerca-visible"], `hasta ${maxKm} km`);
    }
    // Si yo escondo la mía o no tengo ubicación, la barrita no hace nada: no hay distancias que comparar
    for (const other of [MES["distancia escondida"], MES["sin ubicación"]]) {
      const page = await nearbyPage(other, parseNearbyFilters({ bodyType: "misma-celda", maxKm: "1" }));
      assert.deepEqual(page.people.map((p) => p.id).sort(), [...ids].sort());
    }
  } finally {
    await db.delete(schema.user).where(inArray(schema.user.id, ids));
  }
});

test("la caja de búsqueda nunca deja afuera a alguien dentro del radio", () => {
  for (const [lat, lng] of [[-34.6, -58.4], [-54.8, -68.3], [0, 0], [64, 20]]) {
    for (const km of [1.5, 5.5, 27.5, 52.5]) {
      const box = boundingBox(lat, lng, km);
      for (let i = 0; i < 2000; i++) {
        // Puntos al azar alrededor, un poco más allá del radio
        const pLat = lat + (rand() * 2 - 1) * (km / 100);
        const pLng = lng + (rand() * 2 - 1) * (km / (100 * Math.cos((pLat * Math.PI) / 180)));
        if (distanceKm(lat, lng, pLat, pLng) > km) continue;
        assert.ok(pLat >= box.minLat && pLat <= box.maxLat && pLng >= box.minLng && pLng <= box.maxLng, `${lat},${lng} ${km} km`);
      }
    }
  }
});
