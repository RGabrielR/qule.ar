import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import sharp from "sharp";

/** Un grupo cerrado que se abre: quien entra directo no ve nada de lo que se habló antes (ver groupHistory.ts). */
test("lo que se habló antes de abrir un grupo", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "qule-apertura-"));
  process.env.DATA_DIR = dir;
  process.env.GROUP_PHOTO_AUTO = "true";
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => {
    await closeDb();
    await rm(dir, { recursive: true, force: true });
  });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { groupRoutes } = await import("./routes/groups.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { toqueRoutes } = await import("./routes/toques.js");
  const { canOpenGroupAttachment } = await import("./groupAttachments.js");
  const { membersWithoutAccess } = await import("./groupHistory.js");
  const { saveImage } = await import("./storage.js");
  const app = new Hono().route("/", groupRoutes).route("/", socialRoutes).route("/", toqueRoutes);
  app.onError((err, c) => c.text(err.message, err instanceof HTTPException ? err.status : 500));
  const { group, groupMember, groupMessage, groupPoll } = schema;

  type Quote = { id: string; body: string | null; beforeOpening?: boolean } | null;
  type Message = { id: string; body: string | null; replyTo: Quote };
  async function account(name: string) {
    const credentials = { email: `${name}@example.test`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ");
    const call = async (method: string, url: string, json?: unknown) => app.request(url, {
      method, headers: { cookie, "content-type": "application/json" }, body: json === undefined ? undefined : JSON.stringify(json),
    });
    const status = async (method: string, url: string, json?: unknown) => (await call(method, url, json)).status;
    const get = async <T>(url: string) => {
      const res = await call("GET", url);
      assert.equal(res.status, 200, url);
      return await res.json() as T;
    };
    return {
      id: user.id, call, status, get,
      enter: async (id: string) => {
        const res = await call("POST", `/groups/${id}/requests`);
        return res.ok && Boolean((await res.json()).joined);
      },
      reads: async (id: string) => (await get<{ messages: Message[] }>(`/groups/${id}/messages`)).messages.map((m) => m.body),
      info: (id: string) => get<{ openToAll: boolean | null; openedAt: string | null }>(`/groups/${id}`),
      row: async (id: string) => (await get<{ id: string; unread: boolean; openedAt: string | null }[]>("/groups")).find((g) => g.id === id)!,
    };
  }

  const owner = await account("duena");
  const early = await account("integrante");
  let n = 0;
  /** Un mensaje ya publicado, sin pasar por el antispam. */
  async function say(groupId: string, body: string, at = new Date(), extra: Partial<typeof groupMessage.$inferInsert> = {}) {
    const id = `m${++n}`;
    await db.insert(groupMessage).values({ id, groupId, userId: early.id, body, status: "published", scheduledAt: at, createdAt: at, ...extra });
    return id;
  }
  const create = async (name: string, openToAll = false) => {
    const res = await owner.call("POST", "/groups", { name, openToAll });
    assert.equal(res.status, 200);
    const { id } = await res.json() as { id: string };
    await db.insert(groupMember).values({ groupId: id, userId: early.id });
    return id;
  };
  const edit = async (id: string, json: unknown) => assert.equal(await owner.status("PATCH", `/groups/${id}`, json), 200);
  const wait = () => new Promise((resolve) => setTimeout(resolve, 5));
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000);

  const id = await create("Grupo que se abre");
  await db.update(group).set({ photosEnabledAt: hoursAgo(5) }).where(eq(group.id, id));
  const photoKey = await saveImage(await sharp({ create: { width: 20, height: 20, channels: 3, background: "orange" } }).png().toBuffer());
  const secret = await say(id, "secreto de antes", hoursAgo(3), { mentions: [{ start: 0, end: 7, userId: owner.id }] });
  const oldPhoto = await say(id, "", hoursAgo(2), { photoKey });
  const oldAudio = await say(id, "", hoursAgo(2), { audioKey: "audio-de-antes", audioSeconds: 3 });
  const oldPoll = await say(id, "¿Encuesta de antes?", hoursAgo(1));
  await db.insert(groupPoll).values({ messageId: oldPoll, options: ["Sí", "No"] });
  await owner.call("PUT", `/groups/${id}/read`);
  await early.call("PUT", `/groups/${id}/read`);
  assert.equal((await owner.info(id)).openedAt, null);

  await wait();
  const before = Date.now();
  await edit(id, { openToAll: true });
  await wait();
  const reply = await say(id, "respuesta de después", new Date(), { replyToId: secret });
  const newPhoto = await say(id, "", new Date(), { photoKey });
  const newAudio = await say(id, "", new Date(), { audioKey: "audio-de-despues", audioSeconds: 3 });
  const newPoll = await say(id, "¿Encuesta de después?");
  await db.insert(groupPoll).values({ messageId: newPoll, options: ["Sí", "No"] });
  const late = await account("recien");
  assert.equal(await late.enter(id), true);

  await t.test("al abrirlo queda la fecha del aviso, y a quienes ya estaban les aparece como algo sin leer", async () => {
    const { openedAt } = await early.info(id);
    assert.ok(openedAt && Date.parse(openedAt) >= before && Date.parse(openedAt) <= Date.now());
    assert.equal((await early.row(id)).openedAt, openedAt);
    assert.equal((await early.row(id)).unread, true);
    assert.equal((await owner.row(id)).unread, false, "quien lo abrió ya lo sabe");
    const outsider = await account("de-afuera");
    assert.equal((await outsider.info(id)).openedAt, null, "sin ser parte no hace falta saber cuándo se abrió");
  });

  await t.test("el historial arranca en la apertura para quien entra directo, y sigue entero para los demás", async () => {
    assert.deepEqual(await late.reads(id), ["respuesta de después", "", "", "¿Encuesta de después?"]);
    for (const who of [owner, early]) assert.equal((await who.reads(id))[0], "secreto de antes");
    assert.equal((await early.reads(id)).length, 8);
    const { messages, hasMore } = await late.get<{ messages: { id: string; scheduledAt: string }[]; hasMore: boolean }>(`/groups/${id}/messages`);
    assert.equal(hasMore, false);
    const page = await late.get<{ messages: Message[] }>(`/groups/${id}/messages?before=${encodeURIComponent(messages[0].scheduledAt)}&cursorId=${messages[0].id}`);
    assert.deepEqual(page.messages, []);
    const legacy = await late.get<{ messages: Message[] }>(`/groups/${id}/messages?before=${encodeURIComponent(messages[0].scheduledAt)}`);
    assert.deepEqual(legacy.messages, []);
    const all = await late.get<{ messages: Message[] }>(`/groups/${id}/messages?after=${encodeURIComponent(hoursAgo(9).toISOString())}&cursorId=0`);
    assert.equal(all.messages.length, 4);
    assert.equal(await late.status("GET", `/groups/${id}/messages?around=${secret}`), 404);
    const around = await late.get<{ messages: Message[]; hasMore: boolean }>(`/groups/${id}/messages?around=${reply}`);
    assert.deepEqual({ n: around.messages.length, more: around.hasMore }, { n: 4, more: false });
    assert.equal(await early.status("GET", `/groups/${id}/messages?around=${secret}`), 200);
  });

  await t.test("las citas a lo de antes van sin texto", async () => {
    const quoteFor = async (who: typeof late) =>
      (await who.get<{ messages: Message[] }>(`/groups/${id}/messages`)).messages.find((m) => m.id === reply)!.replyTo!;
    assert.deepEqual(await quoteFor(late), { id: secret, authorName: "integrante", body: null, beforeOpening: true });
    assert.deepEqual(await quoteFor(early), { id: secret, authorName: "integrante", body: "secreto de antes" });
    // En vivo: a quién no hay que mandarle el texto
    assert.deepEqual(await membersWithoutAccess(secret), [late.id]);
    assert.deepEqual(await membersWithoutAccess(reply), []);
    assert.equal(await late.status("POST", `/groups/${id}/messages`, { body: "¿qué decía?", replyToId: secret }), 400);
    assert.equal(await late.status("POST", `/groups/${id}/messages`, { body: "hola", replyToId: reply }), 200);
  });

  await t.test("fotos y audios", async () => {
    const photosOf = async (who: typeof late, query = "") => (await who.get<{ photos: Message[]; hasOlder: boolean }>(`/groups/${id}/photos${query}`));
    assert.deepEqual((await photosOf(late)).photos.map((p) => p.id), [newPhoto]);
    assert.deepEqual((await photosOf(early)).photos.map((p) => p.id), [newPhoto, oldPhoto]);
    assert.equal((await photosOf(late, `?around=${newPhoto}`)).hasOlder, false);
    for (const cursor of ["around", "before", "after"]) assert.equal(await late.status("GET", `/groups/${id}/photos?${cursor}=${oldPhoto}`), 404);
    assert.deepEqual((await photosOf(late, `?before=${newPhoto}`)).photos, []);
    assert.equal(await late.status("GET", `/groups/${id}/messages/${oldPhoto}/photo`), 404);
    assert.equal(await late.status("GET", `/groups/${id}/messages/${newPhoto}/photo`), 200);
    assert.equal(await early.status("GET", `/groups/${id}/messages/${oldPhoto}/photo`), 200);
    // El archivo del audio pasa por el mismo control
    assert.equal(await canOpenGroupAttachment("audio", id, oldAudio, late.id), null);
    assert.equal(await canOpenGroupAttachment("audio", id, newAudio, late.id), "audio-de-despues");
    assert.equal(await canOpenGroupAttachment("audio", id, oldAudio, early.id), "audio-de-antes");
  });

  await t.test("menciones, encuestas, reacciones y reportes de antes: como si no existieran", async () => {
    assert.equal(await late.status("GET", `/groups/${id}/messages/${secret}/mentions/0`), 404);
    assert.equal(await early.status("GET", `/groups/${id}/messages/${secret}/mentions/0`), 200);
    assert.equal(await late.status("PUT", `/groups/${id}/polls/${oldPoll}/vote`, { option: 0 }), 404);
    assert.equal(await late.status("PUT", `/groups/${id}/polls/${newPoll}/vote`, { option: 0 }), 200);
    assert.equal(await early.status("PUT", `/groups/${id}/polls/${oldPoll}/vote`, { option: 0 }), 200);
    assert.equal(await late.status("PUT", `/reactions/group/${secret}`, { kind: "fuego" }), 404);
    assert.equal(await late.status("PUT", `/reactions/group/${reply}`, { kind: "fuego" }), 200);
    const report = (messageId: string) => late.status("POST", "/reports", {
      userId: early.id, reason: "acoso", messageId, messageKind: "group",
      details: "Contexto sintético para el reporte: qué pasó, dónde fue y cuándo. ".repeat(2),
    });
    for (const old of [secret, oldPhoto, oldAudio, oldPoll]) assert.equal(await report(old), 400);
    assert.equal(await report(reply), 200);
  });

  await t.test("guardar otra cosa con el grupo ya abierto no mueve la fecha ni avisa de nuevo", async () => {
    const { openedAt } = await early.info(id);
    await early.call("PUT", `/groups/${id}/read`);
    await wait();
    await edit(id, { openToAll: true, description: "Otra" });
    assert.equal((await early.info(id)).openedAt, openedAt);
    assert.equal((await early.row(id)).unread, false);
  });

  await t.test("si se cierra y se vuelve a abrir, cada quien conserva lo suyo y quien entra ve desde la nueva apertura", async () => {
    const first = (await early.info(id)).openedAt!;
    await edit(id, { openToAll: false });
    assert.equal((await early.info(id)).openedAt, null, "cerrado no se avisa que es abierto");
    await wait();
    await say(id, "charla con el grupo cerrado");
    await wait();
    await edit(id, { openToAll: true });
    assert.ok((await early.info(id)).openedAt! > first);
    await wait();
    await say(id, "después de reabrir");
    const third = await account("tercera");
    assert.equal(await third.enter(id), true);
    assert.deepEqual(await third.reads(id), ["después de reabrir"]);
    const seen = await late.reads(id);
    assert.equal(seen[0], "respuesta de después");
    assert.ok(seen.includes("charla con el grupo cerrado"), "ya era parte cuando se habló");
    assert.equal((await early.reads(id))[0], "secreto de antes");
  });

  await t.test("a quien aceptan o invitan ve todo, como siempre; y salir y volver a entrar directo es entrar de nuevo", async () => {
    const accepted = await account("aceptada");
    const invited = await account("invitada");
    await edit(id, { openToAll: false });
    assert.equal(await accepted.enter(id), false);
    const { items } = await owner.get<{ items: { id: string }[] }>(`/groups/${id}/requests`);
    assert.equal(await owner.status("POST", `/groups/${id}/requests/${items[0].id}/accept`), 200);
    await edit(id, { openToAll: true });
    assert.equal(await owner.status("POST", `/groups/${id}/invites`, { userId: invited.id }), 200);
    assert.equal(await invited.enter(id), true);
    for (const who of [accepted, invited]) assert.equal((await who.reads(id))[0], "secreto de antes");
    await accepted.call("POST", `/groups/${id}/leave`);
    assert.equal(await accepted.enter(id), true);
    assert.deepEqual(await accepted.reads(id), []);
  });

  await t.test("en un grupo que nace abierto no cambia nada", async () => {
    const born = await create("Nació abierto", true);
    await say(born, "lo primero", hoursAgo(1));
    const guest = await account("curiosa");
    assert.equal(await guest.enter(born), true);
    assert.deepEqual(await guest.reads(born), ["lo primero"]);
    assert.equal((await guest.info(born)).openedAt, null, "sin aviso");
    const [member] = await db.select().from(groupMember).where(and(eq(groupMember.groupId, born), eq(groupMember.userId, guest.id)));
    assert.equal(member.historyFrom, null);
  });
});
