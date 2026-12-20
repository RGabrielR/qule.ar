import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";

test("las fotos se habilitan por tamaño y antigüedad, y no se pierden si el grupo se achica", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-fotos-criterio-"));
  process.env.DATA_DIR = dir;
  process.env.GROUP_PHOTO_PILOT_IDS = "a-mano";
  process.env.GROUP_PHOTO_AUTO = "true";
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { env } = await import("./env.js");
  const { saveImage } = await import("./storage.js");
  const { enableGroupPhotos } = await import("./groupPhotoRollout.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { and, eq, isNotNull, ne } = await import("drizzle-orm");
  const { default: sharp } = await import("sharp");
  const app = new Hono().route("/", groupRoutes);

  const credentials = { email: "ana@example.test", password: "clave-para-pruebas" };
  const { user: ana } = await auth.api.signUpEmail({ body: { ...credentials, name: "ana" } });
  await db.insert(schema.profile).values({ userId: ana.id, displayName: "ana", birthdate: "1990-01-01" });
  await db.update(schema.user).set({ emailVerified: true, createdAt: new Date(Date.now() - 30 * 86_400_000) }).where(eq(schema.user.id, ana.id));
  const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
  const cookie = login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ");

  const people = Array.from({ length: 99 }, (_, i) => ({ id: `p${i}`, name: `p${i}`, email: `p${i}@example.test` }));
  await db.insert(schema.user).values(people);
  const now = new Date();
  // Ana está en todos, así que `members` la cuenta
  const groups: { id: string; members: number; days: number; extra?: Partial<typeof schema.group.$inferInsert> }[] = [
    { id: "100-de-7", members: 100, days: 7 }, { id: "100-de-6", members: 100, days: 6.9 },
    { id: "99-de-8", members: 99, days: 8 }, { id: "50-de-15", members: 50, days: 15 },
    { id: "50-de-14", members: 50, days: 14.9 }, { id: "49-de-90", members: 49, days: 90 },
    { id: "a-mano", members: 1, days: 0 }, { id: "general", members: 100, days: 90, extra: { isGeneral: true } },
    { id: "de-baja", members: 100, days: 90, extra: { removedAt: now } },
  ];
  for (const g of groups) {
    await db.insert(schema.group).values({ id: g.id, name: g.id, createdAt: new Date(now.getTime() - g.days * 86_400_000), ...g.extra });
    await db.insert(schema.groupMember).values([ana, ...people].slice(0, g.members).map(({ id }) => ({ groupId: g.id, userId: id })));
  }
  const enabled = async () => (await db.select({ id: schema.group.id }).from(schema.group)
    .where(isNotNull(schema.group.photosEnabledAt)).orderBy(schema.group.id)).map((g) => g.id);

  assert.equal(await enableGroupPhotos(now), 2);
  assert.deepEqual(await enabled(), ["100-de-7", "50-de-15"]);
  assert.equal(await enableGroupPhotos(now), 0, "no vuelve a marcar los que ya estaban");

  const get = (path: string) => app.request(path, { headers: { cookie } });
  const canSend = async (id: string) => (await (await get(`/groups/${id}`)).json() as { photoPilot: boolean }).photoPilot;
  assert.equal(await canSend("100-de-7"), true);
  assert.equal(await canSend("50-de-15"), true);
  assert.equal(await canSend("a-mano"), true);
  assert.equal(await canSend("49-de-90"), false);
  assert.equal(await canSend("general"), false);

  // Se puede mandar en un grupo habilitado, y en los demás no
  const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: { r: 128, g: 128, b: 128 } } }).png().toBuffer();
  const send = (id: string) => {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(png)], "foto.png", { type: "image/png" }));
    return app.request(`/groups/${id}/messages/photo`, { method: "POST", headers: { cookie }, body });
  };
  assert.equal((await send("49-de-90")).status, 404);
  const sent = await send("50-de-15");
  assert.equal(sent.status, 200);
  const { message } = await sent.json() as { message: { id: string } };
  const photo = `/groups/50-de-15/messages/${message.id}/photo`;
  assert.equal((await get(photo)).status, 200);
  // Una foto en un grupo sin habilitar tampoco se abre
  await db.insert(schema.groupMessage).values({
    id: "sin-habilitar", groupId: "49-de-90", userId: ana.id, body: "", photoKey: await saveImage(png), status: "published", scheduledAt: now,
  });
  assert.equal((await get("/groups/49-de-90/messages/sin-habilitar/photo")).status, 404);

  // El grupo se achica: las fotos siguen
  await db.delete(schema.groupMember).where(and(eq(schema.groupMember.groupId, "50-de-15"), ne(schema.groupMember.userId, ana.id)));
  await enableGroupPhotos(now);
  assert.equal(await canSend("50-de-15"), true);
  assert.equal((await get(photo)).status, 200);

  // Sin GROUP_PHOTO_AUTO quedan solo los de la lista
  env.GROUP_PHOTO_AUTO = false;
  assert.equal(await canSend("50-de-15"), false);
  assert.equal((await get(photo)).status, 404);
  assert.equal(await canSend("a-mano"), true);
  env.GROUP_PHOTO_AUTO = true;
  // Los que cumplen el plazo más tarde entran en la pasada siguiente
  assert.equal(await enableGroupPhotos(new Date(now.getTime() + 86_400_000)), 2);
  assert.deepEqual(await enabled(), ["100-de-6", "100-de-7", "50-de-14", "50-de-15"]);
});
