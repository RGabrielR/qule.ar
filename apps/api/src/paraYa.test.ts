import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import sharp from "sharp";

test("Para ya: media hora, una vez por día, y al terminar no queda nada", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-paraya-"));
  Object.assign(process.env, { DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: "http://localhost:3001", SMTP_URL: "" });
  process.env.DATA_KEY ??= randomBytes(32).toString("base64");
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    try {
      await closeDb();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  t.mock.method(console, "log", () => {});
  await runMigrations();
  const { nearbyPage, parseNearbyFilters } = await import("./routes/nearby.js");
  const pq = await import("./paraYa.js");
  const { readImage, saveImage } = await import("./storage.js");
  const { keepEvidence, purgeSuspendedContent } = await import("./suspension.js");

  await db.insert(schema.user).values(["ana", "beto"].map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  await db.insert(schema.profile).values(["ana", "beto"].map((id) => ({ userId: id, displayName: id, birthdate: "1990-01-01" })));
  const image = async () => saveImage(new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "teal" } }).png().toBuffer()).buffer);
  const list = async () => (await nearbyPage({ userId: "beto", cellLat: null, cellLng: null, showDistance: true }, parseNearbyFilters({ paraya: "1" }))).people;
  const min = (n: number, from = new Date()) => new Date(from.getTime() + n * 60_000);

  // El día cambia a la medianoche de Argentina (3:00 UTC)
  assert.equal(pq.argentinaDayStart(new Date("2026-12-16T02:59:00Z")).toISOString(), "2026-12-15T03:00:00.000Z");
  assert.equal(pq.argentinaDayStart(new Date("2026-12-16T03:00:00Z")).toISOString(), "2026-12-16T03:00:00.000Z");

  // Arranca una sola vez, aunque toque dos veces
  assert.deepEqual(await list(), []);
  assert.deepEqual((await Promise.all([1, 2].map(() => pq.startParaYa("ana", "hola")))).sort(), [false, true]);
  const [ana] = await list();
  assert.equal(ana!.paraYa!.text, "hola");

  // Hasta tres fotos, aunque suba varias a la vez
  const keys = await Promise.all(Array.from({ length: 5 }, image));
  const added = await Promise.all(keys.map((k) => pq.addParaYaPhoto("ana", k, null)));
  assert.equal(added.filter(Boolean).length, 3);
  const key = keys[added.indexOf(true)]!;
  assert.equal((await list())[0]!.paraYa!.photos.length, 3);

  // Filtros y orden: carla está más cerca y avisó antes; dani no tiene ninguna foto; ana solo la tiene en Para ya
  const here = { cellLat: -34.6, cellLng: -58.4 };
  await db.insert(schema.user).values(["carla", "dani"].map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  await db.insert(schema.profile).values([
    { userId: "carla", displayName: "carla", birthdate: "1990-01-01", ...here },
    { userId: "dani", displayName: "dani", birthdate: "1990-01-01", cellLat: -34.7, cellLng: -58.4 },
  ]);
  await db.update(schema.profile).set({ cellLat: -34.92, cellLng: -57.95 }).where(eq(schema.profile.userId, "ana"));
  await db.insert(schema.photo).values({ id: "pc", userId: "carla", key: "carla.webp" });
  await pq.startParaYa("carla", null, min(-20));
  await pq.startParaYa("dani", null, min(-10));
  const ids = async (q: Record<string, string>) => (await nearbyPage({ userId: "beto", ...here, showDistance: true }, parseNearbyFilters({ paraya: "1", ...q }))).people.map((p) => p.id);
  assert.deepEqual(await ids({}), ["carla", "dani", "ana"]);
  assert.deepEqual(await ids({ orden: "recientes" }), ["ana", "dani", "carla"]);
  assert.deepEqual(await ids({ withPhoto: "1" }), ["carla", "ana"]);
  assert.deepEqual(await ids({ maxKm: "25", orden: "recientes" }), ["dani", "carla"]);
  await db.delete(schema.user).where(inArray(schema.user.id, ["carla", "dani"]));

  // Quién ve las fotos
  const sees = async (who: string) => (await pq.paraYaPhotoAccess(key, who))!.visible;
  assert.equal(await sees("beto"), true);
  await db.insert(schema.block).values({ blockerId: "ana", blockedId: "beto" });
  assert.equal(await sees("beto"), false);
  assert.equal(await sees("ana"), true);
  assert.deepEqual(await list(), []);
  await db.delete(schema.block);
  await db.update(schema.profile).set({ incognito: true }).where(eq(schema.profile.userId, "ana"));
  assert.equal(await sees("beto"), false);
  assert.equal((await pq.myParaYa("ana")).active?.text, "hola");
  await db.update(schema.profile).set({ incognito: false }).where(eq(schema.profile.userId, "ana"));

  // Una foto reportada queda como prueba; las demás se borran al terminar
  await db.insert(schema.report).values({ id: "r", reporterId: "beto", targetUserId: "ana", reason: "spam", evidenceKeys: [key] });
  const other = keys.find((k, i) => added[i] && k !== key)!;
  await pq.sweepParaYa(); // todavía está activo: no toca nada
  assert.equal((await pq.paraYaKeys("ana")).length, 3);
  await pq.endParaYa("ana");
  assert.deepEqual(await list(), []);
  assert.ok(await readImage(key));
  assert.equal(await readImage(other), null);
  assert.equal((await db.select().from(schema.paraYa))[0]!.body, null);

  // Terminarlo antes no devuelve el turno de hoy
  assert.deepEqual(await pq.myParaYa("ana"), { active: null, available: false });
  assert.equal(await pq.startParaYa("ana", null), false);
  assert.equal(await pq.addParaYaPhoto("ana", keys[4]!, null), false);
  // Mañana sí
  const tomorrow = min(24 * 60 + 1);
  assert.equal((await pq.myParaYa("ana", tomorrow)).available, true);
  assert.equal(await pq.startParaYa("ana", "otra vez", tomorrow), true);
  // Cruzar la medianoche con uno activo no deja empezar otro encima
  const late = new Date("2027-01-10T02:50:00Z");
  assert.equal(await pq.startParaYa("beto", "tarde", late), true);
  assert.equal(await pq.startParaYa("beto", "otro", min(15, late)), false);
  assert.equal(await pq.startParaYa("beto", "otro", min(31, late)), true);

  // Vence solo: primero se limpia y, al otro día, se va hasta el registro
  await pq.sweepParaYa(new Date("2027-01-20T12:00:00Z"));
  assert.equal((await db.select().from(schema.paraYa)).length, 0);

  // Al suspender: lo que hace falta queda como prueba y el resto se borra
  assert.equal(await pq.startParaYa("ana", "x"), true);
  const last = await image();
  assert.equal(await pq.addParaYaPhoto("ana", last, null), true);
  await keepEvidence("ana");
  await purgeSuspendedContent("ana");
  assert.deepEqual(await list(), []);
  assert.ok(await readImage(last));
  assert.ok((await db.select().from(schema.report))[0]!.evidenceKeys.includes(last));
});
