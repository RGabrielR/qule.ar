import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Hono } from "hono";
import sharp from "sharp";
import { bestExplicit, NUDENET_LABELS } from "./explicit/nudenet.js";

/** Salida de mentira del modelo: [1, 4 + clases, cajas], con los puntajes que se pasan por caja. */
function fakeOutput(boxes: Record<string, number>[]) {
  const classes = NUDENET_LABELS.length;
  const data = new Float32Array((4 + classes) * boxes.length);
  boxes.forEach((scores, i) => {
    for (const [label, score] of Object.entries(scores)) {
      data[(4 + NUDENET_LABELS.indexOf(label as (typeof NUDENET_LABELS)[number])) * boxes.length + i] = score;
    }
  });
  return { data, dims: [1, 4 + classes, boxes.length] };
}

test("solo cuentan genitales o culo al descubierto, y solo si es lo más probable de cada caja", () => {
  const none = fakeOutput([{ MALE_BREAST_EXPOSED: 0.95 }, { BELLY_EXPOSED: 0.9 }, { BUTTOCKS_COVERED: 0.9 }, { FACE_MALE: 0.8 }]);
  const pick = ({ score, label }: { score: number; label: string | null }) => ({ score, label });
  assert.deepEqual(pick(bestExplicit(none.data, none.dims)), { score: 0, label: null });
  // Lo que vio en cada clase queda para calibrar (redondeado; las cajas de menos de 5% no cuentan)
  assert.deepEqual(bestExplicit(none.data, none.dims).labels, { MALE_BREAST_EXPOSED: 0.95, BELLY_EXPOSED: 0.9, BUTTOCKS_COVERED: 0.9, FACE_MALE: 0.8 });

  // En la primera caja gana la cara: el culo en segundo lugar no cuenta (igual que NudeNet)
  const some = fakeOutput([{ FACE_MALE: 0.9, BUTTOCKS_EXPOSED: 0.6 }, { MALE_GENITALIA_EXPOSED: 0.7 }, { BUTTOCKS_EXPOSED: 0.4 }]);
  assert.deepEqual(pick(bestExplicit(some.data, some.dims)), { score: some.data[(4 + 14) * 3 + 1], label: "MALE_GENITALIA_EXPOSED" });
});

test("calibración: cuántas tapa de más, cuántas se escapan y qué puntaje mínimo se equivoca menos", async () => {
  const { summarize } = await import("./explicit/calibration.js");
  const rows: import("./explicit/calibration.js").Decision[] = [
    { score: 0.9, explicit: true, labels: { MALE_GENITALIA_EXPOSED: 0.9 } },
    { score: 0.6, explicit: false, labels: { BUTTOCKS_EXPOSED: 0.6 } },
    { score: 0.4, explicit: true, labels: { BUTTOCKS_EXPOSED: 0.4 } },
    { score: 0.35, explicit: true, labels: { BUTTOCKS_COVERED: 0.8, BUTTOCKS_EXPOSED: 0.35 } },
    { score: 0, explicit: true, labels: { BUTTOCKS_COVERED: 0.7 } },
    { score: 0.1, explicit: false, labels: { FACE_MALE: 0.9, BUTTOCKS_EXPOSED: 0.1 } },
  ];
  const s = summarize(rows, 0.5);
  assert.equal(s.decisions, 6);
  assert.deepEqual(s.current, { threshold: 0.5, tappedWrongly: 1, missed: 3 });
  // Con 35% se escapa solo la que no tiene nada explícito y sigue una de más: 2 errores en vez de 4
  assert.deepEqual(s.suggested, { threshold: 0.35, tappedWrongly: 1, missed: 1 });
  // En las que se escaparon, el modelo vio sobre todo "culo cubierto"
  assert.deepEqual(s.missedLabels, [{ label: "BUTTOCKS_COVERED", count: 2 }, { label: "BUTTOCKS_EXPOSED", count: 1 }]);
  assert.deepEqual(s.wronglyLabels, [{ label: "BUTTOCKS_EXPOSED", count: 1 }]);
  // Dudosas: de 25% (incluido) a 50%. El tramo acompaña al puntaje mínimo
  assert.deepEqual(s.doubtful, { from: 0.25, decisions: 2, explicit: 2 });
  assert.deepEqual(summarize(rows, 0.4).doubtful, { from: 0.2, decisions: 1, explicit: 1 });
  assert.equal(summarize(rows, 0.25).doubtful.from, 0.13);
});

test("la marca de foto explícita solo tapa la foto a quien eligió no verlas", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "qule-explicitas-"));
  process.env.DATA_DIR = dir;
  process.env.ADMIN_EMAILS = "equipo@example.test";
  delete process.env.DATABASE_URL;
  delete process.env.SMTP_URL;
  const { db, schema, runMigrations, closeDb } = await import("./db/index.js");
  t.after(async () => { await closeDb(); await rm(dir, { recursive: true, force: true }); });
  await runMigrations();
  const { auth } = await import("./auth.js");
  const { meRoutes } = await import("./routes/me.js");
  const { socialRoutes } = await import("./routes/social.js");
  const { nearbyRoutes } = await import("./routes/nearby.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { grant } = await import("./staff.js");
  const { checkNext, pendingCount, runQueue, sleep } = await import("./explicit/queue.js");

  // Las esperas no dejan escuchas colgadas en el signal: la cola corre todo el día con el mismo
  const longRun = new AbortController();
  for (let i = 0; i < 20; i++) await sleep(1, longRun.signal);
  assert.equal(getEventListeners(longRun.signal, "abort").length, 0);
  const cut = sleep(60_000, longRun.signal);
  longRun.abort();
  await cut;
  assert.equal(getEventListeners(longRun.signal, "abort").length, 0);
  const { testDetector } = await import("./explicit/index.js");
  const { eq } = await import("drizzle-orm");
  const app = new Hono().basePath("/api").route("/", meRoutes).route("/", socialRoutes).route("/", nearbyRoutes).route("/", adminRoutes);

  async function account(name: string) {
    const credentials = { email: `${name}@example.test`, password: "clave-para-pruebas" };
    const { user } = await auth.api.signUpEmail({ body: { ...credentials, name } });
    await db.update(schema.user).set({ emailVerified: true }).where(eq(schema.user.id, user.id));
    const login = await auth.api.signInEmail({ body: credentials, asResponse: true });
    const cookie = login.headers.getSetCookie().map((s) => s.split(";")[0]).join("; ");
    const res = await app.request("/api/me/profile", {
      method: "PUT", headers: { cookie, "content-type": "application/json" },
      body: JSON.stringify({ displayName: name, birthdate: "1990-01-01", acceptTerms: true }),
    });
    assert.equal(res.status, 200);
    return { id: user.id, cookie };
  }
  const json = (cookie: string, path: string, init: { method?: string; body?: unknown } = {}) => app.request(`/api${path}`, {
    method: init.method ?? "GET",
    headers: { cookie, ...(init.body !== undefined && { "content-type": "application/json" }) },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
  });
  async function upload(cookie: string, color: string, isPrivate = false) {
    const png = await sharp({ create: { width: 40, height: 40, channels: 3, background: color } }).png().toBuffer();
    const body = new FormData();
    body.set("file", new File([new Uint8Array(png)], "foto.png", { type: "image/png" }));
    if (isPrivate) body.set("private", "1");
    const res = await app.request("/api/me/photos", { method: "POST", headers: { cookie }, body });
    assert.equal(res.status, 200);
    return (await res.json()).id as string;
  }

  const [autor, tapa, mira, mod, equipo] = [
    await account("autor"), await account("tapa"), await account("mira"), await account("modera"), await account("equipo"),
  ];
  await grant(mod.id, ["reports"], equipo.id);

  // Las cuentas nuevas arrancan con la opción prendida
  const [nueva] = await db.select({ hide: schema.profile.hideExplicit }).from(schema.profile).where(eq(schema.profile.userId, tapa.id));
  assert.equal(nueva.hide, true);
  assert.equal((await json(mira.cookie, "/me/privacy", { method: "PUT", body: { hideExplicit: false } })).status, 200);

  // El modelo de mentira marca las fotos rojas. La privada no se revisa.
  const roja = await upload(autor.cookie, "red");
  const naranja = await upload(autor.cookie, "orange");
  const privada = await upload(autor.cookie, "red", true);
  while (await checkNext(testDetector)) { /* revisa todo lo pendiente */ }
  const rows = new Map((await db.select().from(schema.photo).where(eq(schema.photo.userId, autor.id))).map((p) => [p.id, p]));
  assert.equal(rows.get(roja)!.explicit, true);
  assert.equal(rows.get(naranja)!.explicit, false);
  assert.ok(rows.get(naranja)!.explicitCheckedAt);
  assert.equal(rows.get(privada)!.explicitCheckedAt, null);

  // Grilla: misma gente y mismo orden con la opción prendida o apagada; solo cambia si se ve borrosa
  type Grid = { people: { id: string; blur: boolean }[] };
  const gridTapa = (await (await json(tapa.cookie, "/nearby")).json()) as Grid;
  const gridMira = (await (await json(mira.cookie, "/nearby")).json()) as Grid;
  const others = (g: Grid) => g.people.map((p) => p.id).filter((id) => id !== tapa.id && id !== mira.id);
  assert.deepEqual(others(gridTapa), others(gridMira));
  assert.equal(gridTapa.people.find((p) => p.id === autor.id)?.blur, true);
  assert.equal(gridMira.people.find((p) => p.id === autor.id)?.blur, false);

  // Fotitos del chat general, toques, visitas y mensajes: el autor lleva la marca y cada quien la tapa según su
  // configuración (features/explicit/useExplicitBlur). Sin marca, el campo no va.
  const { authorsFor } = await import("./lib.js");
  const authors = await authorsFor([autor.id, tapa.id]);
  assert.equal(authors.get(autor.id)?.explicit, true);
  assert.equal("explicit" in authors.get(tapa.id)!, false);

  // Perfil: borrosa solo la roja, solo para quien eligió taparlas, nunca para quien la subió
  const blurOf = async (cookie: string) => ((await (await json(cookie, `/users/${autor.id}`)).json()) as { photosBlur: boolean[] }).photosBlur;
  assert.deepEqual(await blurOf(tapa.cookie), [true, false]);
  assert.deepEqual(await blurOf(mira.cookie), [false, false]);
  assert.deepEqual(await blurOf(autor.cookie), [false, false]);

  // Quien la subió ve que está tapada y puede pedir que la revisen
  type MyPhoto = { id: string; explicit: boolean; explicitReview: string | null };
  const mine = async () => ((await (await json(autor.cookie, "/me")).json()) as { photos: MyPhoto[] }).photos;
  assert.deepEqual((await mine()).map((p) => [p.id, p.explicit, p.explicitReview]), [[roja, true, null], [naranja, false, null], [privada, false, null]]);
  assert.equal((await json(autor.cookie, `/me/photos/${naranja}/explicit-review`, { method: "POST" })).status, 400);
  assert.equal((await json(tapa.cookie, `/me/photos/${roja}/explicit-review`, { method: "POST" })).status, 404);
  assert.equal((await json(autor.cookie, `/me/photos/${roja}/explicit-review`, { method: "POST" })).status, 200);
  assert.equal((await mine()).find((p) => p.id === roja)?.explicitReview, "requested");

  // Moderación ve el pedido y corrige: "no es explícita". Quien no modera, no.
  assert.equal((await json(tapa.cookie, "/admin/explicit")).status, 403);
  const requested = (await (await json(mod.cookie, "/admin/explicit?status=requested")).json()) as { id: string; person: { id: string } }[];
  assert.deepEqual(requested.map((r) => [r.id, r.person.id]), [[roja, autor.id]]);
  const marked = (await (await json(mod.cookie, "/admin/explicit?status=marked")).json()) as { id: string }[];
  assert.deepEqual(marked.map((r) => r.id), [roja]);
  assert.equal((await json(mod.cookie, `/admin/explicit/${roja}`, { method: "POST", body: { explicit: false } })).status, 200);
  assert.deepEqual(await blurOf(tapa.cookie), [false, false]);
  assert.equal((await mine()).find((p) => p.id === roja)?.explicitReview, "reviewed");
  assert.deepEqual(await (await json(mod.cookie, "/admin/explicit?status=requested")).json(), []);
  // El registro apunta a la foto, no a la cuenta: no suma en el historial de nadie
  const log = await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, roja));
  assert.equal(log.length, 1);
  assert.equal((await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, autor.id))).length, 0);
  // Ningún reporte por la marca
  assert.equal((await db.select().from(schema.report)).length, 0);

  // "Debería estar tapada": quien las tapa avisa de la naranja, que el modelo no marcó
  const flag = (cookie: string, owner: string, id: string) => json(cookie, `/users/${owner}/photos/${id}/explicit-flag`, { method: "POST" });
  assert.equal((await flag(autor.cookie, autor.id, naranja)).status, 400); // la propia no
  assert.equal((await flag(tapa.cookie, autor.id, privada)).status, 404); // la del álbum privado no
  assert.equal((await flag(mira.cookie, autor.id, naranja)).status, 403); // avisa solo quien eligió taparlas
  assert.equal((await flag(tapa.cookie, autor.id, naranja)).status, 200);
  assert.equal((await flag(tapa.cookie, autor.id, naranja)).status, 200); // avisar dos veces no suma
  type Flagged = { id: string; flags: number; flaggedAt: string | null };
  const flagged = (await (await json(mod.cookie, "/admin/explicit?status=flagged")).json()) as Flagged[];
  assert.deepEqual(flagged.map((r) => [r.id, r.flags]), [[naranja, 1]]);
  // Hasta que moderación decide, sigue sin tapar para los demás
  assert.deepEqual(await blurOf(tapa.cookie), [false, false]);
  // Moderación confirma: queda tapada para quien eligió taparlas, sale de los avisos
  assert.equal((await json(mod.cookie, `/admin/explicit/${naranja}`, { method: "POST", body: { explicit: true } })).status, 200);
  assert.deepEqual(await blurOf(tapa.cookie), [false, true]);
  assert.deepEqual(await blurOf(mira.cookie), [false, false]);
  assert.deepEqual(await (await json(mod.cookie, "/admin/explicit?status=flagged")).json(), []);
  // Al decidir se borran los avisos: ya no hace falta saber quién avisó
  assert.equal((await db.select().from(schema.explicitFlag)).length, 0);
  // Un aviso sobre una foto ya decidida no se guarda ni la vuelve a abrir
  assert.equal((await flag(tapa.cookie, autor.id, roja)).status, 200);
  assert.equal((await db.select().from(schema.explicitFlag)).length, 0);
  assert.deepEqual(await (await json(mod.cookie, "/admin/explicit?status=flagged")).json(), []);
  // No es un reporte
  assert.equal((await db.select().from(schema.report)).length, 0);

  // Calibración: la roja (99%) no era explícita y la naranja (0%) sí. Con 50%, una de más y una que se escapó.
  type Calibration = { decisions: number; current: { threshold: number; tappedWrongly: number; missed: number } };
  assert.equal((await json(tapa.cookie, "/admin/explicit/calibration")).status, 403);
  const cal = (await (await json(mod.cookie, "/admin/explicit/calibration")).json()) as Calibration;
  assert.equal(cal.decisions, 2);
  assert.deepEqual(cal.current, { threshold: 0.5, tappedWrongly: 1, missed: 1 });

  // Tanda: varias decisiones distintas en un solo pedido, solo para quien modera
  const [t1, t2, t3] = [await upload(tapa.cookie, "red"), await upload(tapa.cookie, "red"), await upload(tapa.cookie, "orange")];
  while (await checkNext(testDetector)) { /* revisa todo lo pendiente */ }
  assert.equal((await flag(tapa.cookie, tapa.id, t3)).status, 400);
  await db.insert(schema.explicitFlag).values({ photoId: t3, userId: mira.id });
  await db.update(schema.photo).set({ explicitFlaggedAt: new Date() }).where(eq(schema.photo.id, t3));
  const send = (cookie: string, decisions: unknown) => json(cookie, "/admin/explicit", { method: "POST", body: { decisions } });
  assert.equal((await send(tapa.cookie, [{ id: t1, explicit: false }])).status, 403);
  assert.equal((await send(mod.cookie, [])).status, 400);
  assert.equal((await send(mod.cookie, Array.from({ length: 101 }, (_, i) => ({ id: `f${i}`, explicit: true })))).status, 400);
  // La roja ya estaba decidida (no se pisa) y "no-existe" ya no está: se saltean y el resto se guarda igual
  const sent = await send(mod.cookie, [
    { id: t1, explicit: false }, { id: t2, explicit: true }, { id: t3, explicit: true }, { id: roja, explicit: true }, { id: "no-existe", explicit: true },
  ]);
  assert.equal(sent.status, 200);
  assert.deepEqual(await sent.json(), { saved: 3, skipped: 2 });
  const after = new Map((await db.select().from(schema.photo)).map((p) => [p.id, p]));
  assert.deepEqual([t1, t2, t3, roja].map((id) => after.get(id)!.explicit), [false, true, true, false]);
  for (const id of [t1, t2, t3]) {
    assert.ok(after.get(id)!.explicitReviewedAt);
    assert.equal(after.get(id)!.explicitReviewedBy, mod.id);
    assert.equal((await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, id))).length, 1);
  }
  assert.equal((await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, roja))).length, 1);
  assert.equal((await db.select().from(schema.explicitFlag)).length, 0);
  assert.deepEqual(await (await json(mod.cookie, "/admin/explicit?status=marked")).json(), []);

  // Dudosas: las que el modelo casi marca y nadie revisó, de mayor a menor puntaje. Siguen sin tapar hasta que se decide
  const [d1, d2, low, marked2, priv] = [await upload(mira.cookie, "green"), await upload(mira.cookie, "green"), await upload(mira.cookie, "green"),
    await upload(mira.cookie, "green"), await upload(mira.cookie, "green")];
  while (await checkNext(testDetector)) { /* revisa todo lo pendiente */ }
  const score = (id: string, explicitScore: number, more = {}) => db.update(schema.photo).set({ explicitScore, ...more }).where(eq(schema.photo.id, id));
  await score(d1, 0.25);
  await score(d2, 0.48);
  await score(low, 0.24);
  await score(marked2, 0.5, { explicit: true });
  await score(priv, 0.45, { isPrivate: true });
  const doubtful = async () => ((await (await json(mod.cookie, "/admin/explicit?status=doubtful")).json()) as { id: string }[]).map((p) => p.id);
  const band = async () => ((await (await json(mod.cookie, "/admin/explicit/calibration")).json()) as { doubtful: object }).doubtful;
  assert.equal((await json(tapa.cookie, "/admin/explicit?status=doubtful")).status, 403);
  assert.deepEqual(await doubtful(), [d2, d1]);
  assert.deepEqual(await band(), { from: 0.25, decisions: 0, explicit: 0, pending: 2 });
  assert.deepEqual(await (await send(mod.cookie, [{ id: d1, explicit: false }, { id: d2, explicit: true }])).json(), { saved: 2, skipped: 0 });
  assert.deepEqual(await doubtful(), []);
  assert.deepEqual(await band(), { from: 0.25, decisions: 2, explicit: 1, pending: 0 });
  assert.deepEqual((await db.select().from(schema.photo).where(eq(schema.photo.id, d2)))[0].explicit, true);

  // La decisión de moderación no la pisa el modelo
  await db.update(schema.photo).set({ explicitCheckedAt: null }).where(eq(schema.photo.id, roja));
  assert.equal(await checkNext(testDetector), false);
  assert.equal((await db.select().from(schema.photo).where(eq(schema.photo.id, roja)))[0].explicit, false);

  // Límite de trabajo: con 240 por minuto, una foto cada 250 ms como mucho
  for (let i = 0; i < 3; i++) await upload(tapa.cookie, "blue");
  assert.equal(await pendingCount(), 3);
  const stop = new AbortController();
  // Se mide cuándo arranca cada foto en el modelo, que es lo que limita la cola. Guardarla después tarda distinto cada vez.
  const starts: number[] = [];
  const running = runQueue({ detect: (image) => { starts.push(Date.now()); return testDetector(image); }, perMinute: 240, signal: stop.signal });
  while (await pendingCount()) await new Promise((r) => setTimeout(r, 50));
  stop.abort();
  await running;
  assert.equal(starts.length, 3);
  for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= 245, `revisó dos fotos con ${starts[i] - starts[i - 1]} ms de diferencia`);
});
