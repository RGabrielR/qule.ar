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
  const { groupPushRecipients, takeGroupEveryoneNotice, takeGroupMentionNotice } = await import("./groupNotify.js");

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

  const small = { id: "g", isGeneral: false };
  // Una búsqueda por nombre no devuelve cuentas de otros grupos, bloqueadas ni la del autor.
  assert.deepEqual((await searchGroupMentions(small, "autor", "Sus")).members.map(({ id }) => id), ["suscripta"]);
  assert.deepEqual((await searchGroupMentions(small, "autor", "bloque")).members, []);
  assert.deepEqual((await searchGroupMentions(small, "autor", "autor")).members, []);
  const body = "Hola @suscripta!";
  const mention = { start: 5, end: body.length - 1, userId: "suscripta" };
  assert.deepEqual(await validateGroupMentions(small, "autor", body, [
    { ...mention, userId: "deOtroGrupo" }, { ...mention, start: 0 }, mention,
  ]), [mention]);
  assert.deepEqual(await validateGroupMentions(small, "autor", "Hola @suscriptas", [mention]), []);

  const target = { groupId: "g", userId: "autor" };
  const mentionedIds = ["suscripta", "suscripta", "silenciada", "bloqueada", "bloqueadora", "deOtroGrupo", "autor", "sinSuscripcion"];
  assert.deepEqual(await groupPushRecipients(target, null, mentionedIds), [{ userId: "suscripta", mentioned: true }]);

  assert.deepEqual(await groupPushRecipients(target, null, [], true), [{ userId: "suscripta", mentioned: true }]);
  assert.equal(await takeGroupMentionNotice("g", "autor", "suscripta"), true);
  assert.equal(await takeGroupMentionNotice("g", "autor", "suscripta"), false);
  assert.equal(await takeGroupMentionNotice("g", "autora-distinta", "suscripta"), true);
  assert.equal(await takeGroupMentionNotice("otro", "autor", "suscripta"), true);
  assert.equal(await takeGroupMentionNotice("g", "autor", "otra-destinataria"), true);
  assert.equal(await takeGroupEveryoneNotice("g", "autor"), true);
  assert.equal(await takeGroupEveryoneNotice("g", "suscripta"), false);
  assert.equal(await takeGroupEveryoneNotice("otro", "deOtroGrupo"), true);

  // Si la cuenta sale del grupo o queda suspendida mientras el mensaje está en cola, ya no recibe la mención.
  await db.update(schema.profile).set({ suspendedAt: new Date() }).where(eq(schema.profile.userId, "suscripta"));
  assert.deepEqual(await groupPushRecipients(target, null, mentionedIds), [{ userId: "suscripta", mentioned: false }]);
  await db.delete(schema.groupMember).where(eq(schema.groupMember.userId, "suscripta"));
  assert.deepEqual(await groupPushRecipients(target, null, mentionedIds), []);

  await t.test("reglas de menciones en los bordes de tamaño y en General", async () => {
    const posters = ["autor", "haceDiez", "haceCuarenta", "haceSetenta", "enCola"];
    const extras = Array.from({ length: 996 }, (_, i) => `integrante-${i}`);
    await db.insert(schema.user).values([...posters.slice(1), ...extras].map((id) => ({
      id, name: id, email: `${id}@example.test`,
    })));
    await db.insert(schema.profile).values(posters.slice(1).map((userId) => ({
      userId, displayName: userId, birthdate: "1990-01-01",
    })));
    const cases = [
      { size: 19, names: posters.slice(1), everyone: true },
      { size: 20, names: posters.slice(1), everyone: false },
      { size: 99, names: posters.slice(1), everyone: false },
      { size: 100, names: ["haceDiez", "haceCuarenta"], everyone: false },
      { size: 1000, names: ["haceDiez", "haceCuarenta"], everyone: false },
      { size: 1001, names: ["haceDiez"], everyone: false },
      { size: 5, names: ["haceDiez"], everyone: false, isGeneral: true },
    ];
    const everyone = { start: 0, end: 6, everyone: true } as const;
    for (const item of cases) {
      const g = { id: `tamaño-${item.size}`, isGeneral: item.isGeneral ?? false };
      await db.insert(schema.group).values({ ...g, name: g.id });
      await db.insert(schema.groupMember).values([...posters, ...extras].slice(0, item.size).map((userId) => ({
        groupId: g.id, userId,
      })));
      await db.insert(schema.groupMessage).values(posters.slice(1).map((userId, index) => ({
        groupId: g.id, userId, id: `${g.id}-${userId}`, body: "Prueba",
        status: userId === "enCola" ? "queued" : "published",
        scheduledAt: new Date(Date.now() - [10, 40, 70, 5][index] * 60_000),
      })));
      const results = await searchGroupMentions(g, "autor", "");
      assert.deepEqual(results.members.map(({ id }) => id).sort(), [...item.names].sort(), g.id);
      assert.equal(results.everyone, item.everyone, g.id);
      assert.deepEqual(await validateGroupMentions(g, "autor", "@todos", [everyone]), item.everyone ? [everyone] : []);
      const delayed = "@haceCuarenta";
      const direct = { start: 0, end: delayed.length, userId: "haceCuarenta" };
      assert.deepEqual(await validateGroupMentions(g, "autor", delayed, [direct]), item.names.includes("haceCuarenta") ? [direct] : []);
    }
    // El grupo se puede agrandar mientras el aviso está en cola.
    assert.equal(await takeGroupEveryoneNotice("tamaño-20", "autor"), false);
    assert.equal(await takeGroupEveryoneNotice("tamaño-5", "autor"), false);
  });
});
