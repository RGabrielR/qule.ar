import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

/** Grupos abiertos: el dueño lo elige al crearlo o editarlo, y se entra sin que nadie acepte (ver openEntry.ts). */
test("grupos abiertos", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-grupos-abiertos-"));
  const festive = "nadie-brinda-solo";
  process.env.DATA_DIR = dir;
  process.env.NOCHEBUENA_GROUP_ID = festive;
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
  const { isDoorOpen } = await import("./openEntry.js");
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
      ask: async (id: string) => {
        const res = await call("POST", `/groups/${id}/requests`);
        return { status: res.status, joined: res.ok ? Boolean((await res.json()).joined) : false };
      },
      sees: async (id: string) => await (await call("GET", `/groups/${id}`)).json() as { openEntry: boolean; openToAll: boolean | null },
      listed: async () => Object.fromEntries(((await (await call("GET", "/groups/all")).json()).groups as { id: string; openEntry: boolean }[])
        .map((g) => [g.id, g.openEntry])),
    };
  }
  const isMember = async (userId: string, id: string) => Boolean((await db.select().from(schema.groupMember)
    .where(and(eq(schema.groupMember.groupId, id), eq(schema.groupMember.userId, userId)))).length);

  const owner = await account("duena");
  const create = async (name: string, extra = {}) => {
    const res = await owner.call("POST", "/groups", { name, ...extra });
    assert.equal(res.status, 200);
    return (await res.json()).id as string;
  };
  const edit = (id: string, json: unknown) => owner.call("PATCH", `/groups/${id}`, json);
  const open = await create("Grupo abierto", { openToAll: true });
  const closed = await create("Grupo de siempre");

  await t.test("al abierto se entra en el momento; a los demás, con solicitud", async () => {
    const guest = await account("invitada");
    assert.deepEqual(await guest.listed(), { [open]: true, [closed]: false });
    const { openEntry, openToAll } = await guest.sees(open);
    assert.deepEqual({ openEntry, openToAll }, { openEntry: true, openToAll: true });
    assert.deepEqual(await guest.ask(open), { status: 200, joined: true });
    assert.equal(await isMember(guest.id, open), true);
    assert.deepEqual(await guest.ask(closed), { status: 200, joined: false });
    assert.equal(await isMember(guest.id, closed), false);
  });

  await t.test("quien sale puede volver sin pedir", async () => {
    const guest = await account("vuelve");
    await guest.ask(open);
    assert.equal((await guest.call("POST", `/groups/${open}/leave`)).status, 200);
    assert.deepEqual(await guest.ask(open), { status: 200, joined: true });
  });

  await t.test("se abre y se cierra al editar, solo el dueño", async () => {
    const id = await create("Grupo que cambia");
    const early = await account("previsora");
    assert.deepEqual(await early.ask(id), { status: 200, joined: false });
    assert.equal((await early.call("PATCH", `/groups/${id}`, { openToAll: true })).status, 403);
    assert.equal((await edit(id, { openToAll: "si" })).status, 400);
    assert.equal((await owner.sees(id)).openToAll, false);

    assert.equal((await edit(id, { openToAll: true })).status, 200);
    assert.equal((await owner.sees(id)).openToAll, true);
    assert.deepEqual(await early.ask(id), { status: 200, joined: true }, "quien ya había pedido entra sin esperar");
    const [request] = await db.select().from(schema.groupJoinRequest).where(eq(schema.groupJoinRequest.userId, early.id));
    assert.equal(request.status, "accepted");

    assert.equal((await edit(id, { description: "Otra" })).status, 200);
    assert.equal((await owner.sees(id)).openToAll, true, "editar otra cosa no lo cierra");

    assert.equal((await edit(id, { openToAll: false })).status, 200);
    const late = await account("tardia");
    assert.deepEqual(await late.ask(id), { status: 200, joined: false });
    assert.equal(await isMember(early.id, id), true, "quien ya estaba se queda");
  });

  await t.test("un moderador no lo puede abrir", async () => {
    const mod = await account("moderadora");
    await db.insert(schema.groupMember).values({ groupId: closed, userId: mod.id, role: "moderator" });
    assert.equal((await mod.call("PATCH", `/groups/${closed}`, { openToAll: true })).status, 403);
  });

  await t.test("a quien expulsaron no vuelve a entrar solo, tampoco después de la espera", async () => {
    const person = await account("expulsada");
    await person.ask(open);
    assert.equal((await owner.call("DELETE", `/groups/${open}/members/${person.id}`)).status, 200);
    assert.equal((await person.ask(open)).status, 429);
    await db.update(schema.groupJoinRequest).set({ resolvedAt: new Date(Date.now() - 30 * 86_400_000) })
      .where(eq(schema.groupJoinRequest.userId, person.id));
    assert.deepEqual(await person.ask(open), { status: 200, joined: false });
    assert.equal(await isMember(person.id, open), false);
    // El resto de los grupos abiertos sigue disponible
    const other = await create("Otro abierto", { openToAll: true });
    const listed = await person.listed();
    assert.equal(listed[open], false);
    assert.equal(listed[other], true);
  });

  await t.test("a quien bloqueó el dueño le toca pedir, sin enterarse de que para el resto es abierto", async () => {
    const person = await account("bloqueada");
    await db.insert(schema.block).values({ blockerId: owner.id, blockedId: person.id });
    const { openEntry, openToAll } = await person.sees(open);
    assert.deepEqual({ openEntry, openToAll }, { openEntry: false, openToAll: null });
    assert.deepEqual(await person.ask(open), { status: 200, joined: false });
  });

  await t.test("el general y Nadie brinda solo no se pueden abrir", async () => {
    await db.insert(schema.group).values([{ id: "general", name: "General", isGeneral: true }, { id: festive, name: "Nadie brinda solo" }]);
    await db.insert(schema.groupMember).values(["general", festive].map((groupId) => ({ groupId, userId: owner.id, role: "owner" })));
    for (const id of ["general", festive]) assert.equal((await edit(id, { openToAll: true })).status, 400);
    const base = { id: festive, isGeneral: false, openToAll: true, directEntryPaused: false };
    assert.equal(isDoorOpen(base, new Date("2026-12-28T15:00:00Z")), false, "va por fechas, no por la opción");
    assert.equal(isDoorOpen(base, new Date("2026-12-31T20:00:00Z")), true);
    assert.equal(isDoorOpen({ ...base, directEntryPaused: true }, new Date("2026-12-31T20:00:00Z")), false);
  });
});
