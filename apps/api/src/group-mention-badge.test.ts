import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { GroupMention } from "@mortero/shared/groupMentions";

test("la @ de Mis grupos: anota a quién mencionaron y se limpia al leer", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-arroba-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { and, eq } = await import("drizzle-orm");
  const { recordGroupMentions } = await import("./groupNotify.js");
  const { unreadGroupMentions } = await import("./groupMentions.js");
  const { markGroupRead } = await import("./groupActivity.js");

  const names = ["autor", "ana", "beto", "bloqueada", "deOtroGrupo"];
  await db.insert(schema.user).values(names.map((id) => ({ id, name: id, email: `${id}@example.com` })));
  await db.insert(schema.profile).values(names.map((userId) => ({ userId, displayName: userId, birthdate: "1990-01-01" })));
  await db.insert(schema.group).values([{ id: "g", name: "Grupo" }, { id: "otro", name: "Otro" }]);
  const past = new Date(Date.now() - 60 * 60_000);
  await db.insert(schema.groupMember).values(["autor", "ana", "beto", "bloqueada"].map((userId) => ({
    groupId: "g", userId, role: "member", lastReadAt: past,
  })));
  await db.insert(schema.groupMember).values({ groupId: "otro", userId: "deOtroGrupo", role: "member", lastReadAt: past });
  await db.insert(schema.block).values({ blockerId: "bloqueada", blockedId: "autor" });

  let n = 0;
  async function publish(mentions: GroupMention[], at = new Date()) {
    const id = `m${++n}`;
    const [row] = await db.insert(schema.groupMessage).values({
      id, groupId: "g", userId: "autor", body: "Hola", mentions, status: "published", scheduledAt: at,
    }).returning();
    await recordGroupMentions(row);
    return id;
  }
  const mentionOf = (userId: string) => ({ start: 0, end: 4, userId });

  // A Ana la mencionan dos veces; las cuentas de otro grupo o con bloqueo no quedan anotadas
  const first = await publish([mentionOf("ana"), mentionOf("deOtroGrupo"), mentionOf("bloqueada"), mentionOf("autor")]);
  const second = await publish([mentionOf("ana")]);
  assert.deepEqual((await unreadGroupMentions("ana")).get("g"), [first, second]);
  assert.equal((await unreadGroupMentions("deOtroGrupo")).size, 0);
  assert.equal((await unreadGroupMentions("bloqueada")).size, 0);
  assert.equal((await unreadGroupMentions("autor")).size, 0);

  // @todos en un grupo chico llega a todos menos a quien escribe y a quien tiene un bloqueo
  const everyone = await publish([{ start: 0, end: 6, everyone: true }]);
  assert.deepEqual((await unreadGroupMentions("beto")).get("g"), [everyone]);
  assert.equal((await unreadGroupMentions("bloqueada")).size, 0);

  // Un mensaje borrado deja de contar
  await db.update(schema.groupMessage).set({ status: "deleted" }).where(eq(schema.groupMessage.id, second));
  assert.deepEqual((await unreadGroupMentions("ana")).get("g"), [first, everyone]);

  // Al leer el grupo se limpian; una mención nueva vuelve a aparecer
  await markGroupRead("g", "ana");
  assert.equal((await unreadGroupMentions("ana")).size, 0);
  const later = await publish([mentionOf("ana")], new Date(Date.now() + 60_000));
  assert.deepEqual((await unreadGroupMentions("ana")).get("g"), [later]);

  // Si alguien sale del grupo, no le quedan menciones colgadas
  await db.delete(schema.groupMember).where(and(eq(schema.groupMember.groupId, "g"), eq(schema.groupMember.userId, "ana")));
  assert.equal((await unreadGroupMentions("ana")).size, 0);
});
