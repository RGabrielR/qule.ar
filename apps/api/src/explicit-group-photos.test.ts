import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";
import sharp from "sharp";

test("las fotos de los grupos también se marcan, y la marca no pasa de una foto a otra", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-explicitas-grupos-"));
  process.env.DATA_DIR = dir;
  process.env.GROUP_PHOTO_PILOT_IDS = "piloto";
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { checkNext, pendingCount } = await import("./explicit/queue.js");
  const { testDetector } = await import("./explicit/index.js");
  const { saveImage } = await import("./storage.js");
  const { eq } = await import("drizzle-orm");
  const app = new Hono().route("/", groupRoutes);

  async function account(name: string) {
    const credentials = { email: `${name}@example.test`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, user.id));
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    return { id: user.id, cookie: login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ") };
  }
  const image = (color: string) => sharp({ create: { width: 40, height: 40, channels: 3, background: color } }).png().toBuffer();
  const [ana, beto] = [await account("ana"), await account("beto")];
  await db.insert(schema.group).values({ id: "piloto", name: "Piloto", ownerId: ana.id });
  await db.insert(schema.groupMember).values([{ groupId: "piloto", userId: ana.id, role: "owner" }, { groupId: "piloto", userId: beto.id }]);

  const get = async <T>(path: string, cookie = beto.cookie) => (await (await app.request(path, { headers: { cookie } })).json()) as T;
  const reviewAll = async () => { while (await checkNext(testDetector)) { /* revisa todo lo pendiente */ } };
  const setGroupPhoto = async (color: string) => {
    const body = new FormData();
    body.set("file", new File([new Uint8Array(await image(color))], "foto.png", { type: "image/png" }));
    assert.equal((await app.request("/groups/piloto/photo", { method: "POST", headers: { cookie: ana.cookie }, body })).status, 200);
  };
  type Marked = { id: string; photoExplicit?: true | "pending" };

  // La foto del grupo: marcada en todos los lugares donde se muestra
  await setGroupPhoto("red");
  assert.equal(await pendingCount(), 1);
  await reviewAll();
  assert.equal((await get<Marked>("/groups/piloto")).photoExplicit, true);
  assert.equal((await get<Marked[]>("/groups")).find((g) => g.id === "piloto")?.photoExplicit, true);
  assert.equal((await get<{ groups: Marked[] }>("/groups/all")).groups.find((g) => g.id === "piloto")?.photoExplicit, true);
  // Al cambiarla, la marca de la anterior no queda y la nueva se revisa
  await setGroupPhoto("orange");
  assert.equal("photoExplicit" in await get<Marked>("/groups/piloto"), false);
  assert.equal(await pendingCount(), 1);
  await reviewAll();
  assert.equal("photoExplicit" in await get<Marked>("/groups/piloto"), false);

  // Si la cambian mientras el modelo mira la anterior, el resultado no cae sobre la nueva
  await setGroupPhoto("red");
  await checkNext(async (bytes) => { await setGroupPhoto("orange"); return testDetector(bytes); });
  const [current] = await db.select().from(schema.group).where(eq(schema.group.id, "piloto"));
  assert.equal(current.photoExplicit, null);
  await reviewAll();

  // Las que se mandan en el grupo
  const now = Date.now();
  const message = async (id: string, color: string, minutesAgo: number) => {
    const at = new Date(now - minutesAgo * 60_000);
    await db.insert(schema.groupMessage).values({ id, groupId: "piloto", userId: id === "naranja" ? beto.id : ana.id, body: "",
      photoKey: await saveImage(new Uint8Array(await image(color)).buffer), status: "published", scheduledAt: at, createdAt: at });
  };
  await message("vieja", "red", 30);
  await message("naranja", "orange", 20);
  await message("roja", "red", 0);
  const marks = async () => Object.fromEntries((await get<{ photos: Marked[] }>("/groups/piloto/photos")).photos.map((p) => [p.id, p.photoExplicit]));
  // Sin revisar: la recién llegada espera al modelo; las viejas se ven, para que nada quede tapado si no está corriendo
  assert.deepEqual(await marks(), { roja: "pending", naranja: undefined, vieja: undefined });
  // Primero la más nueva
  await checkNext(testDetector);
  assert.deepEqual(await marks(), { roja: true, naranja: undefined, vieja: undefined });
  await reviewAll();
  assert.deepEqual(await marks(), { roja: true, naranja: undefined, vieja: true });
  // Un archivo que ya no está no traba la cola
  await db.insert(schema.groupMessage).values({ id: "sin-archivo", groupId: "piloto", userId: ana.id, body: "", photoKey: "no-existe.webp", status: "published", scheduledAt: new Date() });
  await reviewAll();
  assert.equal(await pendingCount(), 0);
});
