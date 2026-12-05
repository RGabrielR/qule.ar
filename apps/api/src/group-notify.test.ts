import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

test("avisos de grupo: solo a quien tiene suscripción, no silenció y no tiene bloqueos", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-avisos-grupo-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { eq } = await import("drizzle-orm");
  const { searchGroupMentions, validateGroupMentions } = await import("./groupMentions.js");
  const { groupPushRecipients } = await import("./groupNotify.js");

  const names = ["autor", "suscripta", "sinSuscripcion", "silenciada", "respondida", "bloqueada", "bloqueadora", "deOtroGrupo"];
  await db.insert(schema.user).values(names.map((id) => ({ id, name: id, email: `${id}@example.com` })));
  await db.insert(schema.profile).values(names.map((userId) => ({
    userId, displayName: userId === "deOtroGrupo" ? "suscripta" : userId, birthdate: "1990-01-01",
  })));
  await db.insert(schema.group).values([{ id: "g", name: "Grupo" }, { id: "otro", name: "Otro" }]);
  await db.insert(schema.groupMember).values(names.filter((id) => id !== "deOtroGrupo").map((userId) => ({
    groupId: "g", userId, role: "member", muted: userId === "silenciada" || userId === "respondida",
  })));
  await db.insert(schema.groupMember).values({ groupId: "otro", userId: "deOtroGrupo", role: "member" });
  await db.insert(schema.pushSubscription).values(names.filter((id) => id !== "sinSuscripcion").map((userId) => ({
    id: userId, userId, endpoint: `https://push.example/${userId}`, p256dh: "p", auth: "a",
  })));
  await db.insert(schema.block).values([
    { blockerId: "autor", blockedId: "bloqueada" },
    { blockerId: "bloqueadora", blockedId: "autor" },
  ]);

  const ids = async (repliedTo: string | null) =>
    (await groupPushRecipients({ groupId: "g", userId: "autor" }, repliedTo)).map((r) => r.userId).sort();

  assert.deepEqual(await ids(null), ["suscripta"]);
  // A quien le respondieron le llega aunque haya silenciado el grupo
  assert.deepEqual(await ids("respondida"), ["respondida", "suscripta"]);
  // Pero no si hay un bloqueo
  assert.deepEqual(await ids("bloqueada"), ["suscripta"]);

  // Una búsqueda por nombre no devuelve cuentas de otros grupos, bloqueadas ni la del autor.
  assert.deepEqual((await searchGroupMentions("g", "autor", "Sus")).map(({ id }) => id), ["suscripta"]);
  assert.deepEqual(await searchGroupMentions("g", "autor", "bloque"), []);
  assert.deepEqual(await searchGroupMentions("g", "autor", "autor"), []);
  const body = "Hola @suscripta!";
  const mention = { start: 5, end: body.length - 1, userId: "suscripta" };
  assert.deepEqual(await validateGroupMentions("g", "autor", body, [
    { ...mention, userId: "deOtroGrupo" }, { ...mention, start: 0 }, mention,
  ]), [mention]);
  assert.deepEqual(await validateGroupMentions("g", "autor", "Hola @suscriptas", [mention]), []);

  const target = { groupId: "g", userId: "autor" };
  const mentionedIds = ["suscripta", "suscripta", "silenciada", "bloqueada", "bloqueadora", "deOtroGrupo", "autor", "sinSuscripcion"];
  assert.deepEqual(await groupPushRecipients(target, null, mentionedIds), [{ userId: "suscripta", mentioned: true }]);

  // Si la cuenta sale del grupo o queda suspendida mientras el mensaje está en cola, ya no recibe la mención.
  await db.update(schema.profile).set({ suspendedAt: new Date() }).where(eq(schema.profile.userId, "suscripta"));
  assert.deepEqual(await groupPushRecipients(target, null, mentionedIds), [{ userId: "suscripta", mentioned: false }]);
  await db.delete(schema.groupMember).where(eq(schema.groupMember.userId, "suscripta"));
  assert.deepEqual(await groupPushRecipients(target, null, mentionedIds), []);
});
