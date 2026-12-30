import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import type { DB } from "./db/index.js";

test("mensajes privados, reportes, revisiones, Registro y pedidos de ingreso: se guardan cifrados y lo viejo se cifra en tandas", async (t) => {
  const client = new PGlite();
  t.after(() => client.close());
  process.env.DATA_KEY ??= randomBytes(32).toString("base64");
  const schema = await import("./db/schema.js");
  const { encryptLegacyMessages } = await import("./db/messages.js");
  const db = drizzle(client, { schema });
  await migrate(db, { migrationsFolder: fileURLToPath(new URL("../drizzle/", import.meta.url)) });

  await db.insert(schema.user).values([
    { id: "ana", name: "Ana", email: "ana@example.test" },
    { id: "beto", name: "Beto", email: "beto@example.test" },
  ]);
  await db.insert(schema.conversation).values({ id: "c", userA: "ana", userB: "beto" });

  // Mensajes de antes del cifrado, escritos crudos. Uno empieza con "v1:" porque así lo escribió alguien.
  await client.exec(`
    INSERT INTO "direct_message" ("id", "conversation_id", "sender_id", "body") VALUES
      ('m1', 'c', 'ana', 'hola, ¿cómo va?'),
      ('m2', 'c', 'beto', 'v1:hola'),
      ('m3', 'c', 'ana', NULL);
    INSERT INTO "report" ("id", "reporter_id", "target_user_id", "reason", "message_body")
      VALUES ('r1', 'beto', 'ana', 'acoso', 'texto reportado');
  `);
  // Los textos que pasaron a cifrarse después: un reporte con detalle y resolución, un pedido de revisión, el Registro y
  // un pedido para entrar a un grupo
  await client.exec(`
    INSERT INTO "report" ("id", "reporter_id", "target_user_id", "reason", "details", "resolution")
      VALUES ('r2', 'ana', 'beto', 'acoso', 'me escribió cosas feas en el chat', 'Cuenta suspendida por acoso');
    INSERT INTO "appeal" ("id", "user_id", "suspended_at", "body", "extra", "response")
      VALUES ('a1', 'beto', now(), 'fue un malentendido', 'les cuento más', 'Revisamos y se mantiene');
    INSERT INTO "mod_action" ("id", "action", "target_id", "details") VALUES ('x1', 'Suspendió', 'beto', 'acoso reiterado');
    INSERT INTO "group" ("id", "name") VALUES ('g', 'Grupo');
    INSERT INTO "group_join_request" ("id", "group_id", "user_id", "message") VALUES ('j1', 'g', 'ana', 'hola, ¿puedo entrar?');
  `);
  const others: [string, string, string][] = [
    ["report", "r2", "details"], ["report", "r2", "resolution"], ["appeal", "a1", "body"], ["appeal", "a1", "extra"],
    ["appeal", "a1", "response"], ["mod_action", "x1", "details"], ["group_join_request", "j1", "message"],
  ];
  const rawOf = async ([table, id, column]: [string, string, string]) =>
    (await client.query<{ v: string }>(`SELECT "${column}" AS v FROM "${table}" WHERE "id" = $1`, [id])).rows[0].v;
  // Uno nuevo, escrito por la app: ya se guarda cifrado
  await db.insert(schema.directMessage).values({ id: "m4", conversationId: "c", senderId: "beto", body: "mensaje nuevo" });

  const raw = async () => Object.fromEntries((await client.query<{ id: string; body: string | null }>(
    `SELECT "id", "body" FROM "direct_message" ORDER BY "id"`,
  )).rows.map((r) => [r.id, r.body]));
  const read = async () => Object.fromEntries((await db.select({ id: schema.directMessage.id, body: schema.directMessage.body })
    .from(schema.directMessage)).map((r) => [r.id, r.body]));
  const expected = { m1: "hola, ¿cómo va?", m2: "v1:hola", m3: null, m4: "mensaje nuevo" };

  assert.match((await raw()).m4!, /^v1:/);
  // Antes de la pasada, lo viejo se lee bien (incluido el que empieza con "v1:")
  assert.deepEqual(await read(), expected);

  assert.equal(await encryptLegacyMessages(db as unknown as DB), 3 + others.length);
  for (const cell of others) assert.match(await rawOf(cell), /^v1:[A-Za-z0-9+/]{38,}/, cell.join("."));
  const [r2] = await db.select({ details: schema.report.details, resolution: schema.report.resolution }).from(schema.report)
    .where(eq(schema.report.id, "r2"));
  assert.deepEqual(r2, { details: "me escribió cosas feas en el chat", resolution: "Cuenta suspendida por acoso" });
  const [a1] = await db.select({ body: schema.appeal.body, extra: schema.appeal.extra, response: schema.appeal.response }).from(schema.appeal);
  assert.deepEqual(a1, { body: "fue un malentendido", extra: "les cuento más", response: "Revisamos y se mantiene" });
  const [x1] = await db.select({ details: schema.modAction.details }).from(schema.modAction);
  assert.equal(x1.details, "acoso reiterado");
  const [j1] = await db.select({ message: schema.groupJoinRequest.message }).from(schema.groupJoinRequest);
  assert.equal(j1.message, "hola, ¿puedo entrar?");

  // Lo nuevo que escribe la app ya se guarda cifrado
  await db.insert(schema.modAction).values({ id: "x2", action: "Descartó", details: "no correspondía" });
  assert.match(await rawOf(["mod_action", "x2", "details"]), /^v1:/);
  const stored = await raw();
  for (const id of ["m1", "m2", "m4"]) assert.match(stored[id]!, /^v1:[A-Za-z0-9+/]{38,}/, id);
  assert.equal(stored.m3, null);
  assert.doesNotMatch(stored.m1!, /hola/);
  assert.deepEqual(await read(), expected);
  const [rep] = await db.select({ body: schema.report.messageBody }).from(schema.report).where(eq(schema.report.id, "r1"));
  assert.equal(rep.body, "texto reportado");
  assert.match(await rawOf(["report", "r1", "message_body"]), /^v1:/);

  // Otra pasada no toca nada
  assert.equal(await encryptLegacyMessages(db as unknown as DB), 0);
  assert.deepEqual(await raw(), stored);

  // Algo con forma de cifrado que no se puede descifrar (por ejemplo, otra clave) falla en vez de mostrarse
  await client.exec(`UPDATE "direct_message" SET "body" = 'v1:${"A".repeat(60)}' WHERE "id" = 'm1'`);
  await assert.rejects(read());
});
