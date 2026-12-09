import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
const REPORT_DETAILS = "Contexto sintético para el reporte: qué pasó, dónde fue y cuándo. ".repeat(2);

test("el piloto de audios valida, publica, restringe el acceso y conserva la evidencia de un reporte", async (t) => {
  const ffmpeg = process.env.FFMPEG_PATH ?? "ffmpeg";
  try {
    execFileSync(ffmpeg, ["-version"], { stdio: "ignore" });
    execFileSync(process.env.FFPROBE_PATH ?? "ffprobe", ["-version"], { stdio: "ignore" });
  } catch {
    return t.skip("La prueba de audio necesita FFmpeg y FFprobe");
  }
  const dir = await mkdtemp(join(tmpdir(), "qule-audios-"));
  Object.assign(process.env, {
    DATA_DIR: dir, DATABASE_URL: "", SMTP_URL: "", NODE_ENV: "test",
    GROUP_AUDIO_PILOT_IDS: "piloto,general", ADMIN_EMAILS: "equipo@example.test",
  });
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    await closeDb();
    await rm(dir, { recursive: true, force: true });
  });
  t.mock.method(console, "log", () => {});
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { limitApiBody } = await import("./requestBody.js");
  const { getRawBlob } = await import("./storage.js");
  const { isEncryptedBlob } = await import("./fileCrypt.js");
  const { grant } = await import("./staff.js");
  const { securityHeaders } = await import("./security.js");
  const { DEFAULT_SPAM_RULES } = await import("./db/schema.js");
  const app = new Hono();
  const origin = "http://localhost:3001";
  app.use("/policy-off", securityHeaders(origin, null));
  app.use("/policy-on", securityHeaders(origin, null, true));
  app.get("/policy-off", (c) => c.text("ok"));
  app.get("/policy-on", (c) => c.text("ok"));
  app.use("/api/*", limitApiBody);
  app.route("/api", groupRoutes).route("/api", socialRoutes).route("/api", adminRoutes);

  async function account(name: string, aged = true) {
    const credentials = { email: `${name}@example.test`, password: "clave-sintetica-para-probar" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.update(schema.user).set({
      emailVerified: true, ...(aged && { createdAt: new Date(Date.now() - 3 * 86_400_000) }),
    }).where(eq(schema.user.id, user.id));
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    return { id: user.id, cookie: login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ") };
  }

  const [sender, listener, outsider, staff, moderator, fresh] = await Promise.all([
    account("autor"), account("integrante"), account("fuera"), account("equipo"), account("modera"), account("nueva", false),
  ]);
  await grant(moderator.id, ["reports"], staff.id);
  await db.insert(schema.group).values([
    { id: "piloto", name: "Piloto" }, { id: "otro", name: "Otro" }, { id: "general", name: "General", isGeneral: true },
  ]);
  await db.insert(schema.groupMember).values([
    { groupId: "piloto", userId: sender.id, role: "owner" },
    { groupId: "piloto", userId: listener.id },
    { groupId: "piloto", userId: fresh.id },
    { groupId: "otro", userId: sender.id, role: "owner" },
    { groupId: "general", userId: sender.id, role: "owner" },
  ]);
  const path = join(dir, "sintetico.m4a");
  execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=400:duration=1", "-c:a", "aac", path], { stdio: "ignore" });
  const bytes = new Uint8Array(await readFile(path));
  const webmPath = join(dir, "sintetico.webm");
  execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=400:duration=1", "-c:a", "libopus", webmPath], { stdio: "ignore" });
  const webm = new Uint8Array(await readFile(webmPath));
  const longPath = join(dir, "largo.m4a");
  execFileSync(ffmpeg, ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=400:duration=31", "-c:a", "aac", longPath], { stdio: "ignore" });
  const long = new Uint8Array(await readFile(longPath));
  function submit(group: string, cookie: string, key = crypto.randomUUID(), data = bytes, type = "audio/mp4") {
    const body = new FormData();
    body.set("file", new File([data], "nota", { type }));
    return app.request(`/api/groups/${group}/messages/audio`, { method: "POST", headers: { cookie, "Idempotency-Key": key }, body });
  }
  function json(path: string, cookie: string, body: unknown, method = "POST") {
    return app.request(`/api${path}`, { method, headers: { cookie, "content-type": "application/json" }, body: JSON.stringify(body) });
  }

  assert.equal((await submit("general", sender.cookie)).status, 404);
  assert.equal((await submit("otro", sender.cookie)).status, 404);
  assert.equal((await submit("piloto", outsider.cookie)).status, 404);
  assert.equal((await submit("piloto", fresh.cookie)).status, 403);
  assert.equal((await submit("piloto", sender.cookie, undefined, new Uint8Array([1, 2, 3]))).status, 400);
  assert.equal((await submit("piloto", sender.cookie, undefined, long)).status, 400);
  assert.equal((await submit("piloto", sender.cookie, undefined, new Uint8Array(3 * 1024 * 1024))).status, 413);
  assert.match((await app.request("/policy-off")).headers.get("permissions-policy")!, /microphone=\(\)/);
  assert.match((await app.request("/policy-on")).headers.get("permissions-policy")!, /microphone=\(self\)/);

  const key = crypto.randomUUID();
  const result = await submit("piloto", sender.cookie, key);
  assert.equal(result.status, 200, await result.clone().text());
  const { message } = await result.json();
  assert.equal(message.status, "published");
  assert.equal(message.audio.hidden, false);
  assert.ok(message.audio.seconds > 0);
  assert.equal("audioKey" in message, false);
  const retried = await submit("piloto", sender.cookie, key);
  assert.equal(retried.status, 200);
  assert.equal((await retried.json()).message.id, message.id);
  const [row] = await db.select().from(schema.groupMessage).where(eq(schema.groupMessage.id, message.id));
  const raw = await getRawBlob(row.audioKey!);
  assert.ok(raw && isEncryptedBlob(raw));
  const open = (cookie: string, range = "bytes=0-1") => app.request(`/api/groups/piloto/messages/${message.id}/audio`, { headers: { cookie, range } });
  const range = await open(listener.cookie);
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-type"), "audio/mp4");
  assert.match(range.headers.get("content-range")!, /^bytes 0-1\//);
  assert.match(range.headers.get("cache-control")!, /no-store/);
  assert.equal((await range.arrayBuffer()).byteLength, 2);
  assert.equal((await open(outsider.cookie)).status, 404);
  // Guardar: un video con la marca de quien lo guarda, con el mismo acceso que escucharlo
  await db.update(schema.profile).set({ displayName: `<b>&"'\u0007 · Ñandú` }).where(eq(schema.profile.userId, listener.id));
  const save = (cookie: string) => app.request(`/api/groups/piloto/messages/${message.id}/audio/video`, { headers: { cookie } });
  const saved = await save(listener.cookie);
  assert.equal(saved.status, 200, await saved.clone().text());
  assert.equal(saved.headers.get("content-type"), "video/mp4");
  assert.match(saved.headers.get("cache-control")!, /no-store/);
  const videoPath = join(dir, "guardado.mp4");
  await writeFile(videoPath, new Uint8Array(await saved.arrayBuffer()));
  const streams = execFileSync(process.env.FFPROBE_PATH ?? "ffprobe", ["-v", "error", "-show_entries", "stream=codec_name", "-of", "csv=p=0", videoPath]).toString();
  assert.match(streams, /h264/);
  assert.match(streams, /aac/);
  const [first, second] = [listener, sender].map(async ({ cookie }) => Buffer.from(await (await save(cookie)).arrayBuffer()));
  assert.notDeepEqual(await first, await second, "cada persona recibe su marca");
  assert.equal((await save(outsider.cookie)).status, 404);
  assert.equal((await open(listener.cookie, "bytes=999999999-")).status, 416);
  await db.insert(schema.block).values({ blockerId: sender.id, blockedId: listener.id });
  assert.equal((await open(listener.cookie)).status, 404);
  assert.equal((await save(listener.cookie)).status, 404);
  await db.delete(schema.block).where(eq(schema.block.blockerId, sender.id));

  assert.equal((await json("/groups/piloto/audio-pilot", listener.cookie, { paused: true }, "PUT")).status, 403);
  assert.equal((await json("/groups/piloto/audio-pilot", sender.cookie, { paused: true }, "PUT")).status, 200);
  assert.equal((await submit("piloto", sender.cookie)).status, 409);
  assert.equal((await open(listener.cookie)).status, 206);
  assert.equal((await json("/groups/piloto/audio-pilot", sender.cookie, { paused: false }, "PUT")).status, 200);
  await db.update(schema.group).set({ spamRules: { ...DEFAULT_SPAM_RULES, burst: 1 } }).where(eq(schema.group.id, "piloto"));
  const queuedResponse = await submit("piloto", sender.cookie, undefined, webm, "audio/webm");
  assert.equal(queuedResponse.status, 200, await queuedResponse.clone().text());
  const { message: queued } = await queuedResponse.json();
  assert.equal(queued.status, "queued");
  const [queuedRow] = await db.select().from(schema.groupMessage).where(eq(schema.groupMessage.id, queued.id));
  assert.equal((await app.request(`/api/groups/piloto/messages/${queued.id}/audio`, { headers: { cookie: sender.cookie } })).status, 404);
  assert.equal((await app.request(`/api/groups/piloto/messages/${queued.id}?onlyQueued=1`, { method: "DELETE", headers: { cookie: sender.cookie } })).status, 200);
  assert.equal(await getRawBlob(queuedRow.audioKey!), null);

  const flag = () => json("/reports", listener.cookie, {
    userId: sender.id, messageId: message.id, messageKind: "group", reason: "amenazas o violencia", details: REPORT_DETAILS,
  });
  assert.equal((await flag()).status, 200);
  assert.equal((await open(listener.cookie)).status, 404);
  assert.equal((await save(listener.cookie)).status, 404);
  const [report] = await db.select().from(schema.report).where(eq(schema.report.messageId, message.id));
  const evidence = (cookie: string) => app.request(`/api/admin/reports/${report.id}/audio-evidence`, { headers: { cookie, range: "bytes=0-1" } });
  assert.equal((await evidence(listener.cookie)).status, 403);
  const proof = await evidence(moderator.cookie);
  assert.equal(proof.status, 206);
  await proof.arrayBuffer();
  const restore = `/admin/reports/${report.id}/restore-group-audio`;
  assert.equal((await json(restore, moderator.cookie, {})).status, 403);
  assert.equal((await json(restore, staff.cookie, {})).status, 200);
  assert.equal((await evidence(staff.cookie)).status, 404);
  assert.equal((await open(listener.cookie)).status, 206);
  assert.equal((await flag()).status, 200);
  const [openReport] = (await db.select().from(schema.report).where(eq(schema.report.messageId, message.id))).filter((r) => r.status === "open");
  const deleted = await app.request(`/api/admin/reports/${openReport.id}/delete-message`, {
    method: "POST", headers: { cookie: moderator.cookie },
  });
  assert.equal(deleted.status, 200);
  assert.equal((await open(listener.cookie)).status, 404);
  assert.ok(await getRawBlob(row.audioKey!), "la prueba del reporte sigue guardada");

  // Al suspender con un reporte urgente, sus otros audios también quedan como prueba
  const { message: another } = await (await submit("piloto", listener.cookie)).json();
  const [anotherRow] = await db.select().from(schema.groupMessage).where(eq(schema.groupMessage.id, another.id));
  await db.insert(schema.report).values({ id: "urgente", reporterId: sender.id, targetUserId: listener.id, reason: "menor de edad" });
  // Dos reportes urgentes más: uno de un mensaje de texto y otro de este audio
  await db.insert(schema.groupMessage).values({ id: "texto", groupId: "piloto", userId: listener.id, body: "Un texto reportado", status: "published", scheduledAt: new Date() });
  for (const messageId of ["texto", another.id]) {
    assert.equal((await json("/reports", sender.cookie, { userId: listener.id, messageId, messageKind: "group", reason: "amenazas o violencia", details: REPORT_DETAILS })).status, 200);
  }
  await db.insert(schema.groupMessage).values({ id: "audio-2", groupId: "piloto", userId: listener.id, body: "", audioKey: "group-audio/00000000-0000-0000-0000-000000000000.m4a", status: "published", scheduledAt: new Date() });
  const { keepEvidence } = await import("./suspension.js");
  await keepEvidence(listener.id);
  const [urgent] = await db.select().from(schema.report).where(eq(schema.report.id, "urgente"));
  assert.ok(urgent.evidenceKeys.includes(anotherRow.audioKey!));
  // El audio reportado sigue primero, y sumar audios como prueba no tapa el texto ni se muestra como foto
  const [audioReport] = await db.select().from(schema.report).where(eq(schema.report.messageId, another.id));
  assert.equal(audioReport.evidenceKeys.length, 2);
  assert.equal(audioReport.evidenceKeys[0], anotherRow.audioKey);
  const listed = await (await json("/admin/reports", staff.cookie, undefined, "GET")).json();
  const all = (Array.isArray(listed) ? listed : listed.reports) as { messageId: string | null; photos: number; message: { body: string | null; audio?: boolean } }[];
  const textReport = all.find((r) => r.messageId === "texto")!;
  assert.equal(textReport.message.body, "Un texto reportado");
  assert.equal(textReport.message.audio, undefined);
  assert.equal(textReport.photos, 0);
  const listedAudio = all.find((r) => r.messageId === another.id)!;
  assert.equal(listedAudio.message.audio, true);
  assert.equal(listedAudio.photos, 0);
});
