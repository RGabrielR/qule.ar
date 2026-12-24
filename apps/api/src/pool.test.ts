import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { test } from "node:test";
import pg from "pg";
import { startTestPostgres } from "./testPostgres.js";
import { surviveDisconnects } from "./db/pool.js";

test("un corte de la base no cierra el proceso, y después se reconecta solo", { timeout: 60_000 }, async (t) => {
  const postgres = await startTestPostgres();
  const pool = new pg.Pool({ connectionString: postgres.url });
  t.after(async () => { await pool.end(); await postgres.close(); });
  t.mock.method(console, "error", () => {});
  surviveDisconnects(pool);
  const one = async () => (await pool.query("select $1::int as n", [1])).rows[0].n;

  await t.test("con conexiones en reposo", async () => {
    await Promise.all([one(), one(), one()]);
    assert.ok(pool.idleCount > 0);
    postgres.down();
    await wait(100);
    assert.equal(pool.totalCount, 0);
    await assert.rejects(one());
    postgres.up();
    assert.equal(await one(), 1);
  });

  await t.test("en medio de una transacción", async () => {
    const client = await pool.connect();
    await client.query("begin");
    postgres.down();
    await wait(100);
    await assert.rejects(client.query("select 1"));
    client.release();
    postgres.up();
    assert.equal(await one(), 1);
  });
});
