import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";

// Con la cuenta de la otra persona suspendida, la charla se lee pero no se le puede escribir, y no aparece en Favoritos.
// Nunca se dice que está suspendida: solo que el perfil no está disponible.
test("a una cuenta suspendida no se le escribe y no está en Favoritos", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-no-disponible-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { premiumRoutes } = await import("./routes/premium.js");
  const app = new Hono().route("/", socialRoutes).route("/", premiumRoutes);
  app.onError((err, c) => c.text(err.message, err instanceof HTTPException ? err.status : 500));

  async function account(name: string) {
    const credentials = { email: `${name}@example.com`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
    const request = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => app.request(url, {
      method, headers: { cookie, "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { id: user.id, request };
  }
  const ana = await account("Ana");
  const beto = await account("Beto");
  const caro = await account("Caro");

  const opened = await ana.request("POST", "/conversations", { userId: beto.id });
  const { id: chat } = await opened.json() as { id: string };
  const send = (body: string, key?: string) => ana.request("POST", `/conversations/${chat}/messages`, { body }, key ? { "Idempotency-Key": key } : {});
  const key = "11111111-1111-4111-8111-111111111111";
  assert.equal((await send("Hola", key)).status, 200);
  await ana.request("PUT", `/favorites/${beto.id}`);
  await ana.request("PUT", `/favorites/${caro.id}`);
  await db.insert(schema.album).values({ id: "al", userId: ana.id, name: "Privado" });

  const favorites = async () => (await (await ana.request("GET", "/favorites")).json() as { id: string }[]).map((p) => p.id).sort();
  const details = async () => await (await ana.request("GET", `/conversations/${chat}`)).json() as Record<string, unknown>;
  const messages = async () => (await db.select().from(schema.directMessage)).length;
  const suspend = (until: Date | null) => db.update(schema.profile)
    .set({ suspendedAt: new Date(Date.now() - 60_000), suspendedUntil: until, suspendReason: "Motivo interno" })
    .where(eq(schema.profile.userId, beto.id));
  const share = (userId: string) => ana.request("PUT", `/album/albums/al/grants/${userId}`, { hours: 1 });
  assert.equal((await share(caro.id)).status, 200);
  const before = await messages();
  assert.equal((await details()).unavailable, undefined);
  assert.deepEqual(await favorites(), [beto.id, caro.id].sort());

  for (const until of [null, new Date(Date.now() + 3_600_000)]) {
    await suspend(until);
    const shown = await ana.request("GET", `/conversations/${chat}`);
    const text = await shown.text();
    assert.equal((JSON.parse(text) as { unavailable: boolean }).unavailable, true);
    assert.doesNotMatch(text, /suspend|Motivo interno/i);

    const rejected = await send("¿Estás?");
    assert.equal(rejected.status, 404);
    assert.equal(await rejected.text(), "Este perfil no está disponible.");
    const album = await share(beto.id);
    assert.equal(album.status, 404);
    assert.equal(await album.text(), "Perfil no disponible");
    // El reintento de un mensaje que ya se había guardado recibe su confirmación
    assert.equal((await send("Hola", key)).status, 200);
    assert.equal(await messages(), before);

    // Lo que ya se dijo se sigue leyendo, y la charla que había se puede volver a abrir
    const history = await (await ana.request("GET", `/conversations/${chat}/messages`)).json() as { messages: { body: string }[] };
    assert.deepEqual(history.messages.map((m) => m.body), ["Hola"]);
    assert.equal((await ana.request("POST", "/conversations", { userId: beto.id })).status, 200);
    assert.equal((await caro.request("POST", "/conversations", { userId: beto.id })).status, 404);
    assert.deepEqual(await favorites(), [caro.id]);
  }

  // Al vencer la suspensión vuelve todo, sin esperar a nada
  await suspend(new Date(Date.now() - 1000));
  assert.equal((await details()).unavailable, undefined);
  assert.equal((await send("Volviste")).status, 200);
  assert.deepEqual(await favorites(), [beto.id, caro.id].sort());
});
