import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";

const PARTY = "nadie-brinda-solo";
const QUOTE = { id: "consigna:anio-nuevo", authorName: "Consigna de las 12", body: "¡Feliz 2027! ¿Qué le pedís al año?" };

test("Las consignas se citan solo en Nadie brinda solo, por texto y por audio", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2027-01-01T03:30:00Z") }); // 00:30 del 1 en Buenos Aires
  const dir = await mkdtemp(join(tmpdir(), "qule-consignas-"));
  Object.assign(process.env, {
    DATA_DIR: dir, DATABASE_URL: "", SMTP_URL: "", NODE_ENV: "test",
    NOCHEBUENA_GROUP_ID: PARTY, GROUP_AUDIO_PILOT_IDS: `${PARTY},otro`,
  });
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    delete process.env.NOCHEBUENA_GROUP_ID;
    await closeDb();
    await rm(dir, { recursive: true, force: true });
  });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const app = new Hono().route("/", groupRoutes);

  const credentials = { email: "autora@example.test", password: "clave-sintetica-para-probar" };
  const { user } = await auth.api.signUpEmail({ body: { ...credentials, name: "Autora" } });
  await db.update(schema.user).set({ emailVerified: true, createdAt: new Date(Date.now() - 30 * 86_400_000) }).where(eq(schema.user.id, user.id));
  await db.insert(schema.profile).values({ userId: user.id, displayName: "Autora", birthdate: "1990-01-01" });
  const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
  const cookie = login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ");
  for (const id of [PARTY, "otro"]) {
    await db.insert(schema.group).values({ id, name: id });
    await db.insert(schema.groupMember).values({ groupId: id, userId: user.id, role: "owner" });
  }

  const text = (group: string, replyToId: string) => app.request(`/groups/${group}/messages`, {
    method: "POST", headers: { cookie, "content-type": "application/json" }, body: JSON.stringify({ body: "Que sea más liviano", replyToId }),
  });

  await t.test("por texto", async () => {
    const sent = await text(PARTY, QUOTE.id);
    assert.equal(sent.status, 200, await sent.clone().text());
    assert.deepEqual((await sent.json()).message.replyTo, QUOTE);
    const list = await (await app.request(`/groups/${PARTY}/messages`, { headers: { cookie } })).json();
    assert.deepEqual(list.messages.at(-1).replyTo, QUOTE, "la cita queda guardada");
    assert.equal((await text(PARTY, "consigna:inventada")).status, 400);
    assert.equal((await text("otro", QUOTE.id)).status, 400);
  });

  await t.test("por audio", async (t) => {
    const path = join(dir, "sintetico.m4a");
    try {
      execFileSync(process.env.FFMPEG_PATH ?? "ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=400:duration=1", "-c:a", "aac", path], { stdio: "ignore" });
    } catch {
      return t.skip("La prueba de audio necesita FFmpeg");
    }
    const bytes = new Uint8Array(await readFile(path));
    const audio = (group: string, replyToId: string) => {
      const body = new FormData();
      body.set("file", new File([bytes], "nota", { type: "audio/mp4" }));
      body.set("replyToId", replyToId);
      return app.request(`/groups/${group}/messages/audio`, { method: "POST", headers: { cookie, "Idempotency-Key": crypto.randomUUID() }, body });
    };
    const sent = await audio(PARTY, QUOTE.id);
    assert.equal(sent.status, 200, await sent.clone().text());
    assert.deepEqual((await sent.json()).message.replyTo, QUOTE);
    assert.equal((await audio("otro", QUOTE.id)).status, 400);
  });
});
