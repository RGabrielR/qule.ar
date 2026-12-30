import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

test("Buzón de sugerencias: anónimo, se publica una sola vez y lo descartado se borra", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-buzon-"));
  Object.assign(process.env, { DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: "http://localhost:3001", SMTP_URL: "", ADMIN_USER_IDS: "duena" });
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    try {
      await closeDb();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  t.mock.method(console, "log", () => {});
  await runMigrations();
  const { addSuggestion, discardSuggestion, listSuggestions, plainForGithub, publishSuggestion } = await import("./suggestions.js");

  await addSuggestion("error", "No me anda el chat, le pasa también a @alguien");
  await addSuggestion("idea", "Estaría bueno un modo claro");

  // Nada en la base dice quién la mandó (assigneeId es quién la programa, y arranca vacío)
  const [row] = await db.select().from(schema.suggestion);
  assert.deepEqual(Object.keys(row!).sort(), ["aiNotice", "assigneeId", "body", "claimedAt", "createdAt", "devAt", "doneAt", "id", "kind", "publishedAt", "title", "url"]);

  assert.equal(row!.assigneeId, null);

  const [bug, idea] = (await listSuggestions()).pending;
  assert.equal(bug!.kind, "error");

  // Si GitHub falla, sigue pendiente y con su texto
  await assert.rejects(publishSuggestion(bug!.id, "El chat no anda", bug!.body!, async () => { throw new Error("caído"); }));
  assert.equal((await listSuggestions()).pending.length, 2);

  // Dos personas publican a la vez: sale una sola discusión, con el texto que dejó quien revisó
  const sent: string[] = [];
  const publish = async (_title: string, body: string) => {
    sent.push(body);
    await new Promise((r) => setTimeout(r, 20));
    return "https://example.test/1";
  };
  const results = await Promise.all([1, 2].map(() => publishSuggestion(bug!.id, "El chat no anda", "No me anda el chat", publish)));
  assert.deepEqual(results.filter(Boolean), ["https://example.test/1"]);
  assert.equal(sent.length, 1);
  assert.match(sent[0]!, /> No me anda el chat\n/);

  // Publicada: queda el link, no el texto, y ya no se puede descartar ni volver a publicar
  const after = await listSuggestions();
  assert.equal(after.published[0]!.url, "https://example.test/1");
  assert.equal((await db.select().from(schema.suggestion)).find((s) => s.id === bug!.id)!.body, null);
  assert.equal(await discardSuggestion(bug!.id), false);
  assert.equal(await publishSuggestion(bug!.id, "Otra vez", "Otra vez", publish), null);

  assert.equal(await discardSuggestion(idea!.id), true);
  assert.equal((await listSuggestions()).pending.length, 0);
  assert.equal((await db.select().from(schema.suggestion)).length, 1);

  // El texto no menciona a nadie, no se engancha con otros issues y no arma imágenes ni HTML
  assert.equal(plainForGithub("hola @ana #12"), "hola @<!-- -->ana \\#<!-- -->12");
  assert.equal(plainForGithub("![x](y) <img>"), "\\!\\[x\\](y) \\<img\\>");

  // Al panel se entra solo con el permiso
  await db.insert(schema.user).values(["duena", "mod"].map((id) => ({ id, name: id, email: `${id}@example.test` })));
  const { can, grant } = await import("./staff.js");
  const u = (id: string) => ({ id, email: `${id}@example.test`, emailVerified: true });
  assert.equal(await can(u("duena"), "suggestions"), true);
  await grant("mod", ["reports"], "duena");
  assert.equal(await can(u("mod"), "suggestions"), false);
  await grant("mod", ["suggestions"], "duena");
  assert.equal(await can(u("mod"), "suggestions"), true);
});
