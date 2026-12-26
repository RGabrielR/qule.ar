import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

const NYE = new Date("2027-01-01T01:00:00Z"); // 22:00 del 31 en Buenos Aires

test("ingreso directo a Nadie brinda solo", async (t) => {
  // El reloj de la app queda en la noche del 31; los temporizadores siguen siendo los de verdad
  t.mock.timers.enable({ apis: ["Date"], now: NYE });
  const dir = await mkdtemp(path.join(tmpdir(), "qule-ingreso-directo-"));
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
  const { canEnterDirectly, isOpenEntryDay } = await import("./openEntry.js");
  const app = new Hono().route("/", groupRoutes);
  app.onError((err, c) => c.text(err.message, err instanceof HTTPException ? err.status : 500));

  async function account(name: string) {
    const credentials = { email: `${name}@example.com`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const call = async (method: string, url: string, json?: unknown) => app.request(url, {
      method, headers: { cookie, "content-type": "application/json" }, body: json === undefined ? undefined : JSON.stringify(json),
    });
    return {
      id: user.id,
      call,
      ask: async (id = groupId) => {
        const res = await call("POST", `/groups/${id}/requests`);
        return { status: res.status, joined: res.ok ? Boolean((await res.json()).joined) : false };
      },
      sees: async (id = groupId) => (await (await call("GET", `/groups/${id}`)).json()).openEntry as boolean,
    };
  }
  const isMember = async (userId: string, id = groupId) => Boolean((await db.select().from(schema.groupMember)
    .where(and(eq(schema.groupMember.groupId, id), eq(schema.groupMember.userId, userId)))).length);
  const statuses = async (userId: string) => (await db.select().from(schema.groupJoinRequest)
    .where(eq(schema.groupJoinRequest.userId, userId))).map((r) => r.status).sort();

  const owner = await account("duena");
  await db.insert(schema.group).values([{ id: groupId, name: "Nadie brinda solo" }, { id: "otro", name: "Otro grupo" }]);
  await db.insert(schema.groupMember).values([
    { groupId, userId: owner.id, role: "owner" },
    { groupId: "otro", userId: owner.id, role: "owner" },
  ]);

  await t.test("el 24 y el 25 enteros, y del 31 a las 12 hasta que termina el 1, en hora de Argentina", () => {
    for (const [time, open] of [
      ["2026-12-24T02:59:59Z", false], ["2026-12-24T03:00:00Z", true], ["2026-12-26T02:59:59Z", true], ["2026-12-26T03:00:00Z", false],
      ["2026-12-31T03:00:00Z", false], ["2026-12-31T14:59:59Z", false], ["2026-12-31T15:00:00Z", true],
      ["2027-01-02T02:59:59Z", true], ["2027-01-02T03:00:00Z", false],
      ["2027-12-24T15:00:00Z", false],
    ] as const) assert.equal(isOpenEntryDay(new Date(time)), open, time);
  });

  await t.test("quien pide entrar queda adentro en el momento", async () => {
    const guest = await account("invitada");
    assert.equal(await guest.sees(), true);
    const listed = (await (await guest.call("GET", "/groups/all")).json()).groups as { id: string; openEntry: boolean }[];
    assert.deepEqual(Object.fromEntries(listed.map((g) => [g.id, g.openEntry])), { [groupId]: true, otro: false });
    assert.deepEqual(await guest.ask(), { status: 200, joined: true });
    assert.equal(await isMember(guest.id), true);
    assert.equal(await guest.sees(), false, "ya es parte: no hay nada que ofrecer");
    assert.equal((await guest.ask()).status, 400);
  });

  await t.test("quien ya había mandado la solicitud entra y no queda pendiente", async () => {
    const early = await account("previsora");
    await db.insert(schema.groupJoinRequest).values({ id: "previa", groupId, userId: early.id });
    assert.deepEqual(await early.ask(), { status: 200, joined: true });
    assert.equal(await isMember(early.id), true);
    assert.deepEqual(await statuses(early.id), ["accepted"]);
  });

  await t.test("a otro grupo, y en otro día, se entra con solicitud", async () => {
    const guest = await account("curiosa");
    assert.deepEqual(await guest.ask("otro"), { status: 200, joined: false });
    assert.equal(await isMember(guest.id, "otro"), false);
    assert.equal(await canEnterDirectly(groupId, guest.id), true);
    assert.equal(await canEnterDirectly(groupId, guest.id, new Date("2026-12-28T15:00:00Z")), false);
  });

  await t.test("a quien expulsaron o rechazaron en Nochebuena, el 31 le toca solicitud", async () => {
    for (const status of ["removed", "rejected"]) {
      const person = await account(status);
      // Hace más de 7 días: ya puede volver a pedir
      await db.insert(schema.groupJoinRequest).values({
        id: `antes-${status}`, groupId, userId: person.id, status, resolvedAt: new Date("2026-12-24T23:00:00Z"),
      });
      assert.equal(await person.sees(), false);
      assert.deepEqual(await person.ask(), { status: 200, joined: false });
      assert.equal(await isMember(person.id), false);
      assert.deepEqual(await statuses(person.id), ["pending", status]);
    }
  });

  await t.test("expulsar durante la noche no deja volver a entrar", async () => {
    const person = await account("expulsada");
    assert.equal((await person.ask()).joined, true);
    assert.equal((await owner.call("DELETE", `/groups/${groupId}/members/${person.id}`)).status, 200);
    assert.equal((await person.ask()).status, 429);
    assert.equal(await isMember(person.id), false);
  });

  await t.test("cuenta el bloqueo de quien administra, no el de cualquier miembro", async () => {
    const member = await account("miembro");
    await member.ask();
    const byMember = await account("bloqueada-por-miembro");
    const byOwner = await account("bloqueada-por-duena");
    await db.insert(schema.block).values([
      { blockerId: member.id, blockedId: byMember.id },
      { blockerId: owner.id, blockedId: byOwner.id },
    ]);
    assert.equal((await byMember.ask()).joined, true);
    assert.deepEqual(await byOwner.ask(), { status: 200, joined: false });
    assert.equal(await isMember(byOwner.id), false);
  });

  await t.test("quien tiene varios reportes urgentes sin revisar pasa por solicitud", async () => {
    const person = await account("reportada");
    for (const n of [1, 2, 3]) {
      const reporter = await account(`reporta${n}`);
      await db.insert(schema.report).values({ id: `r${n}`, reporterId: reporter.id, targetUserId: person.id, reason: "amenazas o violencia" });
    }
    assert.deepEqual(await person.ask(), { status: 200, joined: false });
    assert.equal(await isMember(person.id), false);
  });

  await t.test("quien administra corta el ingreso directo y lo reabre, sin reiniciar", async () => {
    const pause = (who: { call: typeof owner.call }, paused: boolean, id = groupId) => who.call("PUT", `/groups/${id}/direct-entry`, { paused });
    const control = async (who: { call: typeof owner.call }, id = groupId) => (await (await who.call("GET", `/groups/${id}`)).json()).directEntry;
    const mod = await account("moderadora");
    const member = await account("integrante");
    await db.insert(schema.groupMember).values([{ groupId, userId: mod.id, role: "moderator" }, { groupId, userId: member.id }]);
    const early = await account("con-solicitud");
    await db.insert(schema.groupJoinRequest).values({ id: "antes-del-corte", groupId, userId: early.id });

    assert.equal(await control(owner), "open");
    assert.equal(await control(member), null, "a quien no administra no se le ofrece");
    assert.equal(await control(owner, "otro"), null);
    assert.equal((await pause(member, true)).status, 403);
    assert.equal((await pause(early, true)).status, 403);
    assert.equal((await pause(owner, true, "otro")).status, 404);
    assert.equal(await early.sees(), true, "los intentos sin permiso no cortaron nada");

    assert.equal((await pause(mod, true)).status, 200);
    assert.equal(await control(owner), "paused");
    const late = await account("tardia");
    assert.equal(await late.sees(), false);
    const listed = (await (await late.call("GET", "/groups/all")).json()).groups as { id: string; openEntry: boolean }[];
    assert.equal(listed.find((g) => g.id === groupId)?.openEntry, false);
    assert.deepEqual(await late.ask(), { status: 200, joined: false });
    assert.equal(await isMember(late.id), false);
    assert.deepEqual(await statuses(late.id), ["pending"]);
    assert.equal((await early.ask()).status, 409);
    assert.equal(await isMember(member.id), true, "quien ya estaba se queda");

    assert.equal((await pause(owner, false)).status, 200);
    assert.deepEqual(await late.ask(), { status: 200, joined: true });
    assert.deepEqual(await statuses(late.id), ["accepted"]);
  });

  await t.test("fuera de esos días no hay botón ni se puede cambiar", async () => {
    t.mock.timers.setTime(new Date("2027-01-02T15:00:00Z").getTime());
    try {
      assert.equal((await (await owner.call("GET", `/groups/${groupId}`)).json()).directEntry, null);
      assert.equal((await owner.call("PUT", `/groups/${groupId}/direct-entry`, { paused: true })).status, 404);
    } finally {
      t.mock.timers.setTime(NYE.getTime());
    }
  });

  await t.test("sin NOCHEBUENA_GROUP_ID no hay ingreso directo", async () => {
    const guest = await account("sin-grupo");
    delete process.env.NOCHEBUENA_GROUP_ID;
    try {
      assert.deepEqual(await guest.ask(), { status: 200, joined: false });
    } finally {
      process.env.NOCHEBUENA_GROUP_ID = groupId;
    }
  });
});
