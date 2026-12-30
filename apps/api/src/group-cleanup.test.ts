import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";

const DAY = 86_400_000;

test("Grupos: nombres sin repetir y limpieza de los que no usa nadie", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-limpieza-grupos-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes, groupNameKey } = await import("./routes/groups.js");
  const { sweepGroups, EMPTY_GRACE_MS, INACTIVE_GROUP_DAYS, INACTIVE_WARNING_DAYS } = await import("./groupCleanup.js");
  const app = new Hono().route("/", groupRoutes);

  async function account(name: string) {
    const credentials = { email: name + "@example.com", password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    return { id: user.id, cookie };
  }
  const ana = await account("ana");
  const beto = await account("beto");
  const json = (cookie: string, method: string, url: string, body: unknown) =>
    app.request(url, { method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });

  // ---- Nombres: sin mayúsculas, sin tildes y con los espacios juntos cuentan como el mismo ----
  assert.equal(groupNameKey("  Mates   en el PARQUE "), "mates en el parque");
  assert.equal(groupNameKey("Café Lésbico"), "cafe lesbico");
  assert.notEqual(groupNameKey("Año"), groupNameKey("Ano"), "la ñ no se toca");
  await db.insert(schema.group).values({ id: "general", name: "General", isGeneral: true });

  const created = await json(ana.cookie, "POST", "/groups", { name: "Café Lésbico" });
  assert.equal(created.status, 200);
  const { id: cafe } = await created.json() as { id: string };
  for (const name of ["cafe lesbico", "  CAFÉ   lésbico ", "General"]) {
    const again = await json(beto.cookie, "POST", "/groups", { name });
    assert.equal(again.status, 409, `"${name}" ya existe`);
    assert.match(await again.text(), /Ya hay un grupo con ese nombre/);
  }
  const otro = await json(beto.cookie, "POST", "/groups", { name: "Mates en el parque" });
  assert.equal(otro.status, 200);
  const { id: mates } = await otro.json() as { id: string };
  // Renombrar a uno que ya existe, no; cambiarle solo las mayúsculas al propio, sí
  assert.equal((await json(beto.cookie, "PATCH", `/groups/${mates}`, { name: "Café lésbico" })).status, 409);
  assert.equal((await json(ana.cookie, "PATCH", `/groups/${cafe}`, { name: "CAFÉ LÉSBICO" })).status, 200);
  // Un grupo dado de baja por moderación sigue ocupando el nombre mientras se revisa
  await db.update(schema.group).set({ removedAt: new Date(), removedReason: "prueba" }).where(eq(schema.group.id, mates));
  assert.equal((await json(ana.cookie, "POST", "/groups", { name: "Mates en el parque" })).status, 409);
  await db.delete(schema.group).where(eq(schema.group.id, mates));

  // ---- Limpieza ----
  const now = new Date();
  const ago = (days: number) => new Date(now.getTime() - days * DAY);
  await db.update(schema.group).set({ createdAt: ago(200), lastMessageAt: null }).where(eq(schema.group.id, "general"));
  await db.delete(schema.groupMember).where(eq(schema.groupMember.groupId, cafe));
  await db.delete(schema.group).where(eq(schema.group.id, cafe));
  await db.insert(schema.group).values([
    // Creado hace un mes con mensajes recientes, pero recién se quedó sin nadie: se cierra igual (no cuenta la creación)
    { id: "vacio-hace-poco", name: "Vacío hace poco", createdAt: ago(30), lastMessageAt: ago(1) },
    { id: "vacio-de-dias", name: "Vacío de días", createdAt: ago(3) },
    { id: "recien-creado", name: "Recién creado", createdAt: new Date(now.getTime() - EMPTY_GRACE_MS / 2) },
    { id: "callado", name: "Callado", createdAt: ago(200), lastMessageAt: ago(INACTIVE_GROUP_DAYS + 1) },
    { id: "nunca-escribio", name: "Nunca escribió", createdAt: ago(INACTIVE_GROUP_DAYS + 5) },
    { id: "por-cerrarse", name: "Por cerrarse", createdAt: ago(200), lastMessageAt: ago(INACTIVE_GROUP_DAYS - INACTIVE_WARNING_DAYS + 1) },
    { id: "activo", name: "Activo", createdAt: ago(200), lastMessageAt: ago(3) },
    { id: "prueba", name: "Prueba de un reporte", createdAt: ago(200), lastMessageAt: ago(INACTIVE_GROUP_DAYS + 10) },
  ]);
  for (const groupId of ["callado", "nunca-escribio", "por-cerrarse", "activo", "prueba", "general"]) {
    await db.insert(schema.groupMember).values({ groupId, userId: ana.id, role: groupId === "general" ? "member" : "owner" });
  }
  // El grupo "prueba" tiene un reporte abierto: no se borra, se da de baja y queda para moderación
  await db.insert(schema.report).values({ id: "r1", reporterId: beto.id, groupId: "prueba", reason: "otro" });

  const closed = await sweepGroups(now);
  const left = new Map((await db.select({ id: schema.group.id, removedAt: schema.group.removedAt }).from(schema.group)).map((g) => [g.id, g.removedAt]));
  assert.equal(left.has("vacio-hace-poco"), false, "se quedó sin nadie: se borra, aunque el grupo sea viejo y tenga mensajes recientes");
  assert.equal(left.has("vacio-de-dias"), false, "vacío: se borra");
  assert.equal(left.get("recien-creado"), null, "recién creado: todavía puede estar entrando su dueño");
  assert.equal(left.has("callado"), false, "sin mensajes hace más de 90 días: se borra");
  assert.equal(left.has("nunca-escribio"), false, "nunca tuvo mensajes y se creó hace más de 90 días: se borra");
  assert.equal(left.get("por-cerrarse"), null, "a una semana de cerrarse: solo se avisa");
  assert.equal(left.get("activo"), null);
  assert.equal(left.get("general"), null, "el general nunca se toca");
  assert.ok(left.get("prueba"), "si es prueba de un reporte, se da de baja en vez de borrarse");
  assert.equal(closed, 5);

  // Correr de nuevo no hace nada más
  assert.equal(await sweepGroups(now), 0);

  // ---- Una sola persona: se avisa, y a los dos días se cierra ----
  await db.delete(schema.group).where(eq(schema.group.id, "recien-creado"));
  const only = async (id: string, data: Partial<typeof schema.group.$inferInsert> = {}, members = [ana.id]) => {
    await db.insert(schema.group).values({ id, name: id, createdAt: ago(30), ...data });
    for (const userId of members) await db.insert(schema.groupMember).values({ groupId: id, userId, role: userId === ana.id ? "owner" : "member" });
  };
  await only("solo");
  await only("solo-nuevo", { createdAt: ago(11) });
  await only("solo-activo", { lastMessageAt: ago(1) });
  await only("de-a-dos", {}, [ana.id, beto.id]);
  await only("solo-con-pedido");
  await db.insert(schema.groupJoinRequest).values({ id: "p1", groupId: "solo-con-pedido", userId: beto.id, createdAt: ago(2) });
  await only("solo-con-pedido-viejo");
  await db.insert(schema.groupJoinRequest).values({ id: "p2", groupId: "solo-con-pedido-viejo", userId: beto.id, createdAt: ago(20) });
  await only("se-suma-alguien");
  await only("solo-prueba");
  await db.insert(schema.report).values({ id: "r2", reporterId: beto.id, groupId: "solo-prueba", reason: "otro" });

  const state = async () => new Map((await db.select().from(schema.group)).map((g) => [g.id, g]));
  assert.equal(await sweepGroups(now), 0, "la primera vez solo se avisa, aunque lleve un mes así");
  let groups = await state();
  for (const id of ["solo", "solo-con-pedido-viejo", "se-suma-alguien", "solo-prueba"]) assert.ok(groups.get(id)?.aloneWarnedAt, id);
  for (const id of ["solo-nuevo", "solo-activo", "de-a-dos", "solo-con-pedido", "general"]) assert.equal(groups.get(id)!.aloneWarnedAt, null, id);

  await db.insert(schema.groupMember).values({ groupId: "se-suma-alguien", userId: beto.id });
  assert.equal(await sweepGroups(new Date(now.getTime() + DAY)), 0, "todavía no pasaron los dos días");
  assert.equal((await state()).get("se-suma-alguien")!.aloneWarnedAt, null, "entró alguien: la cuenta vuelve a cero");
  // Los tres de acá y "por-cerrarse", que también tiene una sola persona
  assert.equal(await sweepGroups(new Date(now.getTime() + 2 * DAY)), 4);
  groups = await state();
  assert.equal(groups.has("solo"), false);
  assert.equal(groups.has("solo-con-pedido-viejo"), false);
  assert.ok(groups.get("solo-prueba")!.removedAt, "si es prueba de un reporte, se da de baja en vez de borrarse");
  for (const id of ["solo-nuevo", "solo-activo", "de-a-dos", "se-suma-alguien", "solo-con-pedido", "general"]) assert.equal(groups.get(id)!.removedAt, null, id);
});
