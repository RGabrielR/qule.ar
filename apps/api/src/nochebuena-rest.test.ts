import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

const CHRISTMAS = new Date("2026-12-25T23:00:00Z"); // 20:00 del 25 en Buenos Aires
const BOXING_DAY = new Date("2026-12-26T20:00:00Z"); // 17:00 del 26
const AFTER_NEW_YEAR = new Date("2027-01-02T05:00:00Z"); // 02:00 del 2

test("Nadie brinda solo se vacía y descansa entre noche y noche", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: BOXING_DAY });
  const dir = await mkdtemp(path.join(tmpdir(), "qule-nadie-brinda-solo-"));
  const groupId = "nadie-brinda-solo";
  process.env.DATA_DIR = dir;
  process.env.NOCHEBUENA_GROUP_ID = groupId;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    delete process.env.NOCHEBUENA_GROUP_ID;
    await closeDb();
    await rm(dir, { recursive: true, force: true });
  });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { restNochebuenaGroup } = await import("./nochebuenaRest.js");
  const app = new Hono().route("/", groupRoutes);
  app.onError((err, c) => c.text(err.message, err instanceof HTTPException ? err.status : 500));

  async function account(name: string) {
    const credentials = { email: `${name}@example.com`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const call = (method: string, url: string, json?: unknown) => app.request(url, {
      method, headers: { cookie, "content-type": "application/json" }, body: json === undefined ? undefined : JSON.stringify(json),
    });
    return { id: user.id, call };
  }

  const [owner, mod, guest, other, rejected, asking, invited] = await Promise.all(
    ["duena", "moderadora", "invitada", "otra", "rechazada", "pidiendo", "convidada"].map(account),
  );
  await db.insert(schema.group).values({ id: groupId, name: "Nadie brinda solo", lastMessageAt: CHRISTMAS });
  await db.insert(schema.groupMember).values([
    { groupId, userId: owner.id, role: "owner" },
    { groupId, userId: mod.id, role: "moderator" },
    { groupId, userId: guest.id, role: "member" },
    { groupId, userId: other.id, role: "member" },
  ]);
  const message = (id: string, userId: string) => ({ id, groupId, userId, body: `mensaje ${id}`, status: "published", scheduledAt: CHRISTMAS });
  await db.insert(schema.groupMessage).values([message("m1", guest.id), message("m2", other.id), message("prueba", other.id)]);
  await db.insert(schema.reaction).values({ messageId: "m1", scope: "group", userId: other.id, kind: "corazon" });
  await db.insert(schema.report).values({
    id: "r1", reporterId: guest.id, targetUserId: other.id, messageId: "prueba", messageKind: "group", reason: "acoso", status: "open",
  });
  await db.insert(schema.groupJoinRequest).values([
    { id: "s1", groupId, userId: rejected.id, status: "rejected" },
    { id: "s2", groupId, userId: asking.id, status: "pending" },
  ]);
  await db.insert(schema.groupInvite).values({ id: "i1", groupId, userId: invited.id, invitedBy: owner.id, status: "pending" });

  await t.test("en una noche de ingreso directo no toca nada", async () => {
    assert.equal(await restNochebuenaGroup(CHRISTMAS), null);
    assert.equal((await db.select().from(schema.groupMessage)).length, 3);
  });

  await t.test("hasta la hora de vaciarse sigue abierto y avisa a quien es parte cuándo es", async () => {
    t.mock.timers.setTime(Date.parse("2026-12-26T19:59:00Z")); // 16:59 del 26 en Buenos Aires
    assert.equal(await restNochebuenaGroup(), null);
    const closing = { at: "2026-12-26T20:00:00.000Z", back: "2026-12-31T15:00:00.000Z" };
    const info = await (await guest.call("GET", `/groups/${groupId}`)).json();
    assert.deepEqual([info.closing, info.resting], [closing, null]);
    assert.equal((await (await asking.call("GET", `/groups/${groupId}`)).json()).closing, null);
    assert.equal((await guest.call("GET", `/groups/${groupId}/messages`)).status, 200);
    t.mock.timers.setTime(BOXING_DAY.getTime());
  });

  await t.test("pasada la noche, se borran los mensajes y la gente queda adentro", async () => {
    assert.deepEqual(await restNochebuenaGroup(BOXING_DAY), { messages: 2, kept: 1 });
    const messages = await db.select().from(schema.groupMessage);
    assert.deepEqual(messages.map((m) => [m.id, m.status]), [["prueba", "deleted"]], "la prueba del reporte queda, oculta");
    assert.deepEqual(await db.select().from(schema.reaction), []);
    const members = await db.select().from(schema.groupMember).where(eq(schema.groupMember.groupId, groupId));
    assert.deepEqual(members.map((m) => m.role).sort(), ["member", "member", "moderator", "owner"]);
    const requests = await db.select().from(schema.groupJoinRequest);
    assert.deepEqual(requests.map((r) => r.status), ["rejected"], "la rechazada sigue contando para la próxima noche");
    assert.deepEqual(await db.select().from(schema.groupInvite), []);
    const [g] = await db.select().from(schema.group).where(eq(schema.group.id, groupId));
    assert.equal(g!.lastMessageAt, null);
    assert.equal(await restNochebuenaGroup(BOXING_DAY), null, "la segunda pasada no tiene nada que hacer");
  });

  await t.test("mientras descansa no aparece en Explorar y no se puede entrar ni invitar", async () => {
    const listed = (await (await guest.call("GET", "/groups/all")).json()).groups as { id: string }[];
    assert.ok(!listed.some((g) => g.id === groupId));
    const info = await (await guest.call("GET", `/groups/${groupId}`)).json();
    assert.deepEqual(info.resting, { back: "2026-12-31T15:00:00.000Z" }, "el 31 a las 12 de Argentina");
    const ask = await guest.call("POST", `/groups/${groupId}/requests`);
    assert.equal(ask.status, 403);
    assert.equal(await ask.text(), "Nadie brinda solo descansa hasta el 31 de diciembre a las 12.");
    const invite = await owner.call("POST", `/groups/${groupId}/invites`, { userId: guest.id });
    assert.equal(invite.status, 403);
  });

  await t.test("mientras descansa está oculto también para quien es parte y para quien lo administra", async () => {
    for (const person of [guest, owner]) {
      const mine = await (await person.call("GET", "/groups")).json() as { id: string }[];
      assert.ok(!mine.some((g) => g.id === groupId));
      assert.ok((await (await person.call("GET", `/groups/${groupId}`)).json()).resting);
      assert.equal((await person.call("GET", `/groups/${groupId}/messages`)).status, 403);
      assert.equal((await person.call("POST", `/groups/${groupId}/messages`, { body: "hola" })).status, 403);
      assert.equal((await person.call("GET", `/groups/${groupId}/members`)).status, 403);
    }
    assert.equal((await guest.call("PUT", `/groups/${groupId}/notifications`, { muted: false })).status, 200);
    assert.equal((await other.call("POST", `/groups/${groupId}/leave`)).status, 200, "irse se puede siempre");
    assert.equal((await (await other.call("GET", `/groups/${groupId}`)).json()).role, null);
  });

  await t.test("el 31 sigue descansando a la mañana y vuelve a las 12", async () => {
    t.mock.timers.setTime(Date.parse("2026-12-31T14:59:00Z")); // 11:59 en Buenos Aires
    assert.deepEqual((await (await guest.call("GET", `/groups/${groupId}`)).json()).resting, { back: "2026-12-31T15:00:00.000Z" });
    t.mock.timers.setTime(Date.parse("2026-12-31T15:00:00Z"));
    assert.equal((await (await guest.call("GET", `/groups/${groupId}`)).json()).resting, null);
    const listed = (await (await guest.call("GET", "/groups/all")).json()).groups as { id: string }[];
    assert.ok(listed.some((g) => g.id === groupId));
    const mine = await (await guest.call("GET", "/groups")).json() as { id: string }[];
    assert.ok(mine.some((g) => g.id === groupId), "quien estuvo en Navidad ya está adentro");
    assert.equal((await guest.call("POST", `/groups/${groupId}/messages`, { body: "¡Feliz año!" })).status, 200);
    assert.equal(await restNochebuenaGroup(new Date("2026-12-31T23:00:00Z")), null, "esa noche no se toca");
  });

  await t.test("después de Año Nuevo, terminó", async () => {
    t.mock.timers.setTime(AFTER_NEW_YEAR.getTime());
    const info = await (await guest.call("GET", `/groups/${groupId}`)).json();
    assert.deepEqual(info.resting, { back: null });
    assert.equal(await (await guest.call("POST", `/groups/${groupId}/requests`)).text(), "Nadie brinda solo terminó. ¡Gracias por participar!");
  });
});
