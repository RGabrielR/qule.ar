import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("la marca de las fotos lleva el día de Argentina, sin la hora", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-marca-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    await closeDb();
    await rm(dir, { recursive: true, force: true });
  });
  await runMigrations();
  const { viewerLabel } = await import("./viewerLabel.js");
  await db.insert(schema.user).values({ id: "1a2b3c4d-resto", name: "Sol", email: "sol@example.com" });
  const now = new Date("2026-11-28T02:30:00Z"); // todavía es 27 en Buenos Aires
  assert.equal(await viewerLabel("1a2b3c4d-resto", { now }), "Sol · 1a2b3c4d · 27/11");
  assert.equal(await viewerLabel("1a2b3c4d-resto", { now, time: true }), "Sol · 1a2b3c4d · 27/11 23:30");
});
