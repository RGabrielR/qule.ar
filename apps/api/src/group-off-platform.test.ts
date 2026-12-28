import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { Hono } from "hono";

test("en los grupos no se puede llevar gente a Telegram ni a Zangi", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-otras-apps-"));
  process.env.DATA_DIR = dir;
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { OFF_PLATFORM_MESSAGE } = await import("./moderation.js");
  const app = new Hono().route("/", groupRoutes);

  const credentials = { email: "dueno@example.com", password: "clave-para-pruebas" };
  const { user } = await auth.api.signUpEmail({ body: { ...credentials, name: "Dueño" } });
  await db.insert(schema.profile).values({ userId: user.id, displayName: "Dueño", birthdate: "1990-01-01" });
  const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
  const cookie = login.headers.getSetCookie().map((value) => value.split(";")[0]).join("; ");
  const send = (method: string, url: string, body: unknown) => app.request(url, {
    method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body),
  });

  // Nombre y descripción del grupo
  for (const group of [{ name: "Telegram Palermo" }, { name: "Mates", description: "Seguimos en zangi" }]) {
    const res = await send("POST", "/groups", group);
    assert.equal(res.status, 400, JSON.stringify(group));
    assert.match(await res.text(), /Telegram o Zangi/);
  }

  await db.insert(schema.group).values({ id: "grupo", name: "Grupo" });
  await db.insert(schema.groupMember).values({ groupId: "grupo", userId: user.id, role: "owner" });
  const old = await send("PATCH", "/groups/grupo", { description: "Pasate a t.me/+abc123" });
  assert.equal(old.status, 400);

  // Mensajes y encuestas
  for (const body of ["Únanse: t.me/+abc123", "pasen al TELEGRAM", "agregame al zangi 1234567", "tg://join?invite=abc"]) {
    const res = await send("POST", "/groups/grupo/messages", { body });
    assert.equal(res.status, 400, body);
    assert.equal(await res.text(), OFF_PLATFORM_MESSAGE);
  }
  const poll = await send("POST", "/groups/grupo/messages", { body: "¿Dónde seguimos?", poll: { options: ["Acá", "Telegram"] } });
  assert.equal(poll.status, 400);

  const fine = await send("POST", "/groups/grupo/messages", { body: "Me llegó un telegrama de mi abuela" });
  assert.equal(fine.status, 200);
  const sent = (await fine.json()) as { id: string };
  const edit = await send("PATCH", `/groups/grupo/messages/${sent.id}`, { body: "mejor por telegram" });
  assert.equal(edit.status, 400);
});
