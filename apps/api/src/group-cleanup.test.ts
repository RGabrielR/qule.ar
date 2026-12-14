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
  const { sweepGroups, EMPTY_GROUP_DAYS, INACTIVE_GROUP_DAYS, INACTIVE_WARNING_DAYS } = await import("./groupCleanup.js");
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
    { id: "vacio-viejo", name: "Vacío viejo", createdAt: ago(EMPTY_GROUP_DAYS + 1) },
    { id: "vacio-nuevo", name: "Vacío nuevo", createdAt: ago(EMPTY_GROUP_DAYS - 2) },
    { id: "callado", name: "Callado", createdAt: ago(200), lastMessageAt: ago(INACTIVE_GROUP_DAYS + 1) },
    { id: "nunca-escribio", name: "Nunca escribió", createdAt: ago(INACTIVE_GROUP_DAYS + 5) },
    { id: "por-cerrarse", name: "Por cerrarse", createdAt: ago(200), lastMessageAt: ago(INACTIVE_GROUP_DAYS - INACTIVE_WARNING_DAYS + 1) },
    { id: "activo", name: "Activo", createdAt: ago(200), lastMessageAt: ago(3) },
    { id: "prueba", name: "Prueba de un reporte", createdAt: ago(200), lastMessageAt: ago(INACTIVE_GROUP_DAYS + 10) },
  ]);
  for (const groupId of ["vacio-nuevo", "callado", "nunca-escribio", "por-cerrarse", "activo", "prueba", "general"]) {
    if (groupId === "vacio-nuevo") continue;
    await db.insert(schema.groupMember).values({ groupId, userId: ana.id, role: groupId === "general" ? "member" : "owner" });
  }
  // El grupo "prueba" tiene un reporte abierto: no se borra, se da de baja y queda para moderación
  await db.insert(schema.report).values({ id: "r1", reporterId: beto.id, groupId: "prueba", reason: "otro" });

  const closed = await sweepGroups(now);
  const left = new Map((await db.select({ id: schema.group.id, removedAt: schema.group.removedAt }).from(schema.group)).map((g) => [g.id, g.removedAt]));
  assert.equal(left.has("vacio-viejo"), false, "vacío hace más de una semana: se borra");
  assert.equal(left.has("callado"), false, "sin mensajes hace más de 90 días: se borra");
  assert.equal(left.has("nunca-escribio"), false, "nunca tuvo mensajes y se creó hace más de 90 días: se borra");
  assert.equal(left.get("vacio-nuevo"), null, "vacío hace pocos días: todavía no");
  assert.equal(left.get("por-cerrarse"), null, "a una semana de cerrarse: solo se avisa");
  assert.equal(left.get("activo"), null);
  assert.equal(left.get("general"), null, "el general nunca se toca");
  assert.ok(left.get("prueba"), "si es prueba de un reporte, se da de baja en vez de borrarse");
  assert.equal(closed, 4);

  // Correr de nuevo no hace nada más
  assert.equal(await sweepGroups(now), 0);
});
