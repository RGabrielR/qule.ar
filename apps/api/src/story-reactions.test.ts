import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";

test("historias: reacciones privadas y respuestas por mensaje", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-historias-reacciones-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { storyRoutes } = await import("./routes/stories.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { sweepExpiredStories } = await import("./stories.js");
  const app = new Hono().route("/api", storyRoutes).route("/api", socialRoutes);

  async function account(name: string) {
    const credentials = { email: `${name}@example.test`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    await db.update(schema.user).set({ emailVerified: true, createdAt: new Date(Date.now() - 3 * 86_400_000) }).where(eq(schema.user.id, user.id));
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    return { id: user.id, cookie: login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ") };
  }
  type Who = { id: string; cookie: string };
  const call = (who: Who, method: string, path: string, json?: unknown, headers: Record<string, string> = {}) =>
    app.request(`/api${path}`, {
      method,
      headers: { cookie: who.cookie, "content-type": "application/json", ...headers },
      ...(json !== undefined && { body: JSON.stringify(json) }),
    });
  const react = async (who: Who, id: string, kind: string | null) => (await call(who, "PUT", `/stories/${id}/reaction`, { kind })).status;
  const reactors = async (who: Who, id: string) => {
    const res = await call(who, "GET", `/stories/${id}/reactions`);
    return res.status === 200 ? ((await res.json()).people as { id: string; kind: string }[]).map((p) => [p.id, p.kind]) : res.status;
  };
  const storyIn = async (who: Who, id: string) => {
    const { people } = await (await call(who, "GET", "/stories")).json() as { people: { stories: { id: string; reactions?: number; myReaction?: string }[] }[] };
    return people.flatMap((p) => p.stories).find((s) => s.id === id);
  };
  const addStory = (id: string, authorId: string) => db.insert(schema.story)
    .values({ id, authorId, key: `${id}.webp`, expiresAt: new Date(Date.now() + 3_600_000), explicitCheckedAt: new Date() });

  const ana = await account("ana");
  const beto = await account("beto");
  const cira = await account("cira");
  await addStory("de-ana", ana.id);
  await addStory("de-cira", cira.id);

  // ---- Reaccionar: poner, cambiar y sacar ----
  assert.equal(await react(beto, "de-ana", "fuego"), 200);
  assert.equal(await react(beto, "de-ana", "corazon"), 200);
  assert.equal(await react(cira, "de-ana", "brindis"), 200, "las de Año Nuevo, que el selector ofrece el 31/12 y el 1/1");
  assert.equal(await react(cira, "de-ana", "risa"), 200);
  assert.deepEqual(await reactors(ana, "de-ana"), [[cira.id, "risa"], [beto.id, "corazon"]]);
  assert.equal((await storyIn(beto, "de-ana"))?.myReaction, "corazon");
  assert.equal((await storyIn(beto, "de-ana"))?.reactions, undefined, "el conteo no viaja a otras personas");
  assert.equal((await storyIn(ana, "de-ana"))?.reactions, 2);

  // ---- Lo que no se puede ----
  assert.equal(await react(ana, "de-ana", "fuego"), 400);
  assert.equal(await react(beto, "de-ana", "inventada"), 400);
  assert.equal(await react(beto, "no-existe", "fuego"), 404);
  assert.equal(await reactors(beto, "de-ana"), 404, "solo las ve quien publicó");

  // ---- Responder: llega al chat con la historia citada ----
  const { id: chat } = await (await call(beto, "POST", "/conversations", { userId: ana.id })).json() as { id: string };
  const reply = (who: Who, storyId: string, key?: string) => call(who, "POST", `/conversations/${chat}/messages`, { body: "Qué buena foto", storyId }, key ? { "Idempotency-Key": key } : {});
  const key = crypto.randomUUID();
  const sent = await reply(beto, "de-ana", key);
  assert.equal(sent.status, 200);
  const message = await sent.json() as { id: string; story: unknown };
  assert.deepEqual(message.story, { id: "de-ana", thumb: "/api/stories/de-ana/photo?s=thumb" });
  const again = await (await reply(beto, "de-ana", key)).json() as { id: string; story: unknown };
  assert.equal(again.id, message.id, "el reintento no duplica");
  assert.deepEqual(again.story, message.story);
  const history = async (who: Who) => (await (await call(who, "GET", `/conversations/${chat}/messages`)).json() as { messages: { story?: { thumb: string | null } }[] }).messages;
  assert.equal((await history(ana)).length, 1);
  assert.ok((await history(ana))[0].story?.thumb);
  assert.equal((await reply(beto, "de-cira")).status, 400, "la historia tiene que ser de la otra persona");
  assert.equal((await reply(ana, "de-ana")).status, 400, "no se cita la propia");

  // ---- Bloqueo: la reacción deja de verse y no se puede volver a reaccionar ----
  assert.equal((await call(ana, "POST", "/blocks", { userId: cira.id })).status, 200);
  assert.equal(await react(cira, "de-ana", "fuego"), 404);
  assert.deepEqual(await reactors(ana, "de-ana"), [[beto.id, "corazon"]]);
  assert.equal((await storyIn(ana, "de-ana"))?.reactions, 1);

  // ---- Sacar la reacción ----
  assert.equal(await react(beto, "de-ana", null), 200);
  assert.deepEqual(await reactors(ana, "de-ana"), []);
  assert.equal(await react(beto, "de-ana", "hola"), 200);

  // ---- Suspendida: tampoco se ve su reacción ----
  await db.update(schema.profile).set({ suspendedAt: new Date() }).where(eq(schema.profile.userId, beto.id));
  assert.deepEqual(await reactors(ana, "de-ana"), []);
  await db.update(schema.profile).set({ suspendedAt: null }).where(eq(schema.profile.userId, beto.id));

  // ---- Vence: se van las reacciones, la cita queda sin foto y no se puede responder más ----
  await db.update(schema.story).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.story.id, "de-ana"));
  assert.equal((await history(ana))[0].story?.thumb, null);
  assert.equal(await reactors(ana, "de-ana"), 404);
  assert.equal(await react(beto, "de-ana", "fuego"), 404);
  assert.equal((await reply(beto, "de-ana")).status, 400);
  await sweepExpiredStories();
  assert.equal((await db.select().from(schema.storyReaction)).length, 0);
  assert.equal((await history(beto))[0].story?.thumb, null);
});
