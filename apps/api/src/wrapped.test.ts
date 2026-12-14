import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import type { WrappedEdition } from "@mortero/shared/wrapped";

const EDITION: WrappedEdition = {
  id: "prueba",
  startsAt: "2026-12-18T03:00:00Z",
  endsAt: "2026-12-19T03:00:00Z",
  categories: [
    { id: "mama-del-pop", title: "Mamá del pop", options: [{ id: "a", label: "A" }, { id: "b", label: "B" }] },
    { id: "temazo", title: "Temazo del año", options: [{ id: "x", label: "X" }, { id: "y", label: "Y" }] },
  ],
};
const BEFORE = Date.parse("2026-12-17T12:00:00Z");
const DURING = Date.parse("2026-12-18T15:00:00Z");
const AFTER = Date.parse("2026-12-19T03:00:01Z");

test("Wrapped: un voto por categoría, secreto, y solo durante las 24 horas", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-wrapped-"));
  Object.assign(process.env, { DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: "http://localhost:3001", SMTP_URL: "" });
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
  const { voteWrapped, wrappedResults, wrappedState } = await import("./wrapped.js");
  await db.insert(schema.user).values(["ana", "beto", "caro"].map((id) => ({ id, name: id, email: `${id}@example.test` })));

  // Sin opciones elegidas todavía no hay votación
  assert.equal(await wrappedState("ana", DURING, { ...EDITION, categories: [{ id: "c", title: "C", options: [] }] }), null);

  // Antes de abrir y después de cerrar no se vota
  assert.equal(await voteWrapped("ana", "mama-del-pop", "a", BEFORE, EDITION), "closed");
  assert.equal(await voteWrapped("ana", "mama-del-pop", "a", AFTER, EDITION), "closed");
  // Opciones inventadas, no
  assert.equal(await voteWrapped("ana", "mama-del-pop", "zzz", DURING, EDITION), "invalid");
  assert.equal(await voteWrapped("ana", "otra", "a", DURING, EDITION), "invalid");

  // Un voto por persona y categoría; el segundo no suma ni cambia el primero
  assert.equal(await voteWrapped("ana", "mama-del-pop", "a", DURING, EDITION), "ok");
  assert.equal(await voteWrapped("ana", "mama-del-pop", "b", DURING, EDITION), "already");
  assert.equal(await voteWrapped("beto", "mama-del-pop", "a", DURING, EDITION), "ok");
  assert.equal(await voteWrapped("caro", "mama-del-pop", "b", DURING, EDITION), "ok");
  assert.equal(await voteWrapped("caro", "temazo", "y", DURING, EDITION), "ok");

  // Mientras está abierta: cada quien ve en qué categorías votó, y nada de resultados
  const open = await wrappedState("ana", DURING, EDITION);
  assert.deepEqual(open?.voted, ["mama-del-pop"]);
  assert.equal("results" in (open ?? {}), false);
  // Antes y después de las 24 horas no hay nada que mostrar (y no se consulta la base)
  assert.equal(await wrappedState("ana", BEFORE, EDITION), null);
  assert.equal(await wrappedState("ana", AFTER, EDITION), null);

  // El voto es secreto: lo que guarda quién votó no dice qué votó
  const ballotColumns = Object.keys((await db.select().from(schema.wrappedBallot))[0]!).sort();
  assert.deepEqual(ballotColumns, ["categoryId", "edition", "userId"]);
  const tallyColumns = Object.keys((await db.select().from(schema.wrappedTally))[0]!).sort();
  assert.deepEqual(tallyColumns, ["categoryId", "edition", "optionId", "votes"]);

  // Los resultados, para anunciarlos (la ruta es solo para administración)
  assert.deepEqual(await wrappedResults(EDITION), { "mama-del-pop": { a: 2, b: 1 }, temazo: { y: 1 } });

  // Si alguien borra su cuenta, se va su marca de "ya votó" pero su voto sigue contado (no se sabe cuál fue)
  await db.delete(schema.user).where((await import("drizzle-orm")).eq(schema.user.id, "caro"));
  assert.deepEqual(await wrappedResults(EDITION), { "mama-del-pop": { a: 2, b: 1 }, temazo: { y: 1 } });
});
