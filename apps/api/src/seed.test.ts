import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { and, eq, isNotNull, sql } from "drizzle-orm";
import { BODY_TYPES, POSITIONS, TRIBES } from "@mortero/shared/peopleFilters";
import { PEOPLE, people } from "./seed/datos.js";
import { whyNotSeed } from "./seed/guard.js";

const ok = { ENTORNO: "prueba", APP_URL: "https://prueba.example", SEED_PASSWORD: "clave-para-pruebas" };
const empty = { people: 0, others: 0 };

test("Datos de prueba: los frenos para no cargarlos en producción", () => {
  assert.equal(whyNotSeed(ok, empty, false), null);
  assert.match(whyNotSeed({ ...ok, ENTORNO: undefined }, empty, true)!, /ENTORNO=prueba/);
  // El dominio real no pasa ni pidiendo borrar todo
  for (const APP_URL of ["https://qule.ar", "https://QULE.AR/", "https://www.qule.ar"]) {
    assert.match(whyNotSeed({ ...ok, APP_URL }, empty, true)!, /producción/);
  }
  assert.ok(whyNotSeed({ ...ok, APP_URL: undefined }, empty, true));
  assert.ok(whyNotSeed({ ...ok, SEED_PASSWORD: "corta" }, empty, true));
  // Con gente adentro hay que pedir el borrado; con mucha gente de verdad, ni así
  assert.match(whyNotSeed(ok, { people: 100, others: 0 }, false)!, /--borrar-todo/);
  assert.equal(whyNotSeed(ok, { people: 120, others: 20 }, true), null);
  assert.ok(whyNotSeed(ok, { people: 25_000, others: 24_900 }, true));
});

test("Datos de prueba: en una base con mucha gente no corre ni las migraciones", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-datos-otra-base-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { PGlite } = await import("@electric-sql/pglite");
  const open = () => new PGlite(path.join(dir, "pglite"));
  let pg = open();
  await pg.exec(`create table "user" (email text); insert into "user" select 'p' || n || '@example.com' from generate_series(1, 1001) n`);
  await pg.close();

  const env: NodeJS.ProcessEnv = { ...process.env, ...ok, DATA_DIR: dir };
  delete env.DATABASE_URL;
  const run = spawnSync(process.execPath, ["--import", "tsx", "src/seed/seed.ts", "--borrar-todo"], {
    cwd: path.join(import.meta.dirname, ".."), env, encoding: "utf8",
  });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /Hay 1001 cuentas que no son de prueba/);
  pg = open();
  const { rows } = await pg.query("select tablename from pg_tables where schemaname not in ('pg_catalog', 'information_schema')");
  await pg.close();
  assert.deepEqual(rows, [{ tablename: "user" }]);
});

test("Datos de prueba: siempre las mismas personas, adultas y de todos los roles", () => {
  const now = new Date("2026-12-23T15:00:00Z");
  const list = people(now);
  assert.equal(list.length, PEOPLE);
  assert.deepEqual(people(now), list);
  assert.equal(new Set(list.map((p) => p.email)).size, PEOPLE);
  assert.ok(list.every((p) => p.email.endsWith(".example")));
  assert.ok(list.every((p) => p.birthdate <= "2008-12-23"), "todas tienen 18 o más");
  for (const value of POSITIONS) assert.ok(list.some((p) => p.position === value), value);
  for (const value of BODY_TYPES) assert.ok(list.some((p) => p.bodyType === value), value);
  for (const value of TRIBES) assert.ok(list.some((p) => p.tribes.includes(value)), value);
});

test("Datos de prueba: se cargan, se puede entrar y al repetir no queda nada de antes", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-datos-prueba-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema: s, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  const { countPeople, loadTestData } = await import("./seed/load.js");
  assert.deepEqual(await countPeople(), empty, "en una base nueva todavía no hay tablas");
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { putRawBlob } = await import("./storage.js");
  const count = async (table: typeof s.user | typeof s.photo | typeof s.groupMember, where?: ReturnType<typeof eq>) =>
    (await db.select({ n: sql<number>`count(*)::int` }).from(table).where(where))[0].n;

  await loadTestData(ok.SEED_PASSWORD);
  // Alguien que probaba creó su cuenta y subió una foto
  await auth.api.signUpEmail({ body: { name: "Visita", email: "visita@example.com", password: "clave-para-pruebas" } });
  await putRawBlob("foto-de-visita.webp", Buffer.from("x"), "image/webp");
  await loadTestData(ok.SEED_PASSWORD);

  assert.equal(await count(s.user), PEOPLE);
  for (const [id, n] of [["general", 100], ["prueba-grupo-100", 100], ["prueba-grupo-50", 50], ["prueba-grupo-10", 10], ["prueba-grupo-2", 2]] as const) {
    assert.equal(await count(s.groupMember, eq(s.groupMember.groupId, id)), n, id);
  }
  assert.equal(await count(s.photo, eq(s.photo.ai, "generated")), 2);
  assert.equal(await count(s.photo, eq(s.photo.ai, "edited")), 1);
  assert.equal(await count(s.photo, eq(s.photo.explicit, true)), 3);
  assert.equal(await count(s.photo, and(eq(s.photo.explicit, false), isNotNull(s.photo.explicitFlaggedAt))), 1);
  assert.ok(!(await readdir(path.join(dir, "uploads"))).includes("foto-de-visita.webp"));
  const login = await auth.api.signInEmail({ body: { email: "cuenta003@prueba.example", password: ok.SEED_PASSWORD } });
  assert.equal(login.user.id, "prueba-003");
});
