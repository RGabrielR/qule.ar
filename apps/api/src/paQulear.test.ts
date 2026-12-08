import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { eq } from "drizzle-orm";
import sharp from "sharp";

test("Pa' qulear: media hora, una vez por día, y al terminar no queda nada", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-paqulear-"));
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
  const pq = await import("./paQulear.js");
  const { readImage, saveImage } = await import("./storage.js");
  const { keepEvidence, purgeSuspendedContent } = await import("./suspension.js");

  await db.insert(schema.user).values(["ana", "beto"].map((id) => ({ id, name: id, email: `${id}@example.test`, emailVerified: true })));
  await db.insert(schema.profile).values(["ana", "beto"].map((id) => ({ userId: id, displayName: id, birthdate: "1990-01-01" })));
  const image = async () => saveImage(new Uint8Array(await sharp({ create: { width: 8, height: 8, channels: 3, background: "teal" } }).png().toBuffer()).buffer);
  const list = async () => (await nearbyPage({ userId: "beto", cellLat: null, cellLng: null, showDistance: true }, parseNearbyFilters({ paqulear: "1" }))).people;
  const min = (n: number, from = new Date()) => new Date(from.getTime() + n * 60_000);

  // El día cambia a la medianoche de Argentina (3:00 UTC)
  assert.equal(pq.argentinaDayStart(new Date("2026-12-16T02:59:00Z")).toISOString(), "2026-12-15T03:00:00.000Z");
  assert.equal(pq.argentinaDayStart(new Date("2026-12-16T03:00:00Z")).toISOString(), "2026-12-16T03:00:00.000Z");

  // Arranca una sola vez, aunque toque dos veces
  assert.deepEqual(await list(), []);
  assert.deepEqual((await Promise.all([1, 2].map(() => pq.startPaQulear("ana", "hola")))).sort(), [false, true]);
  const [ana] = await list();
  assert.equal(ana!.paQulear!.text, "hola");

  // Hasta tres fotos, aunque suba varias a la vez
  const keys = await Promise.all(Array.from({ length: 5 }, image));
  const added = await Promise.all(keys.map((k) => pq.addPaQulearPhoto("ana", k, null)));
  assert.equal(added.filter(Boolean).length, 3);
  const key = keys[added.indexOf(true)]!;
  assert.equal((await list())[0]!.paQulear!.photos.length, 3);

  // Quién ve las fotos
  const sees = async (who: string) => (await pq.paQulearPhotoAccess(key, who))!.visible;
  assert.equal(await sees("beto"), true);
  await db.insert(schema.block).values({ blockerId: "ana", blockedId: "beto" });
  assert.equal(await sees("beto"), false);
  assert.equal(await sees("ana"), true);
  assert.deepEqual(await list(), []);
  await db.delete(schema.block);
  await db.update(schema.profile).set({ incognito: true }).where(eq(schema.profile.userId, "ana"));
  assert.equal(await sees("beto"), false);
  assert.equal((await pq.myPaQulear("ana")).active?.text, "hola");
  await db.update(schema.profile).set({ incognito: false }).where(eq(schema.profile.userId, "ana"));

  // Una foto reportada queda como prueba; las demás se borran al terminar
  await db.insert(schema.report).values({ id: "r", reporterId: "beto", targetUserId: "ana", reason: "spam", evidenceKeys: [key] });
  const other = keys.find((k, i) => added[i] && k !== key)!;
  await pq.sweepPaQulear(); // todavía está activo: no toca nada
  assert.equal((await pq.paQulearKeys("ana")).length, 3);
  await pq.endPaQulear("ana");
  assert.deepEqual(await list(), []);
  assert.ok(await readImage(key));
  assert.equal(await readImage(other), null);
  assert.equal((await db.select().from(schema.paQulear))[0]!.body, null);

  // Terminarlo antes no devuelve el turno de hoy
  assert.deepEqual(await pq.myPaQulear("ana"), { active: null, available: false });
  assert.equal(await pq.startPaQulear("ana", null), false);
  assert.equal(await pq.addPaQulearPhoto("ana", keys[4]!, null), false);
  // Mañana sí
  const tomorrow = min(24 * 60 + 1);
  assert.equal((await pq.myPaQulear("ana", tomorrow)).available, true);
  assert.equal(await pq.startPaQulear("ana", "otra vez", tomorrow), true);
  // Cruzar la medianoche con uno activo no deja empezar otro encima
  const late = new Date("2027-01-10T02:50:00Z");
  assert.equal(await pq.startPaQulear("beto", "tarde", late), true);
  assert.equal(await pq.startPaQulear("beto", "otro", min(15, late)), false);
  assert.equal(await pq.startPaQulear("beto", "otro", min(31, late)), true);

  // Vence solo: primero se limpia y, al otro día, se va hasta el registro
  await pq.sweepPaQulear(new Date("2027-01-20T12:00:00Z"));
  assert.equal((await db.select().from(schema.paQulear)).length, 0);

  // Al suspender: lo que hace falta queda como prueba y el resto se borra
  assert.equal(await pq.startPaQulear("ana", "x"), true);
  const last = await image();
  assert.equal(await pq.addPaQulearPhoto("ana", last, null), true);
  await keepEvidence("ana");
  await purgeSuspendedContent("ana");
  assert.deepEqual(await list(), []);
  assert.ok(await readImage(last));
  assert.ok((await db.select().from(schema.report))[0]!.evidenceKeys.includes(last));
});
