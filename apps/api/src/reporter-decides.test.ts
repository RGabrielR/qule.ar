import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/**
 * Quien reportó puede suspender, pero no revisar (discusión #523): mantener una suspensión que falta revisar o resolver
 * el pedido de revisión le toca a otra persona del equipo.
 */
test("quien reportó no revisa la suspensión", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-reporta-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, DATA_KEY: randomBytes(32).toString("base64"), NODE_ENV: "test", APP_URL: origin,
    SMTP_URL: "", ADMIN_USER_IDS: "", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-quien-reporta",
  });
  let close: (() => Promise<void>) | undefined;
  t.after(async () => {
    try {
      await close?.();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });
  t.mock.method(console, "log", () => {});
  const { db, closeDb, runMigrations, schema } = await import("./db/index.js");
  close = closeDb;
  await runMigrations();
  const { eq } = await import("drizzle-orm");
  const { auth } = await import("./auth.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", adminRoutes);

  type Account = { id: string; cookie: string };
  const post = (url: string, body: unknown, account?: Account) => app.request(new URL(url, origin), {
    method: "POST", body: JSON.stringify(body),
    headers: { "content-type": "application/json", origin, ...(account && { cookie: account.cookie }) },
  });
  async function account(name: string): Promise<Account> {
    const res = await post("/api/auth/sign-up/email", { name, email: `${name.toLowerCase()}@example.test`, password: "una frase sintética de prueba" });
    assert.equal(res.status, 200);
    const { user } = await res.json() as { user: { id: string } };
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, cookie: res.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ") };
  }
  const [mod, otra, ana, tito, beto, caro] = [
    await account("Mod"), await account("Otra"), await account("Ana"), await account("Tito"), await account("Beto"), await account("Caro"),
  ];
  await db.insert(schema.staffPermission).values([mod, otra].flatMap((a) =>
    ["reports", "sanctions", "appeals"].map((permission) => ({ userId: a.id, permission }))));
  let n = 0;
  const report = async (target: Account, reporter: Account | null, reason = "acoso") => {
    const id = `r${++n}`;
    await db.insert(schema.report).values({ id, reporterId: reporter?.id ?? null, targetUserId: target.id, targetName: "x", reason });
    return id;
  };
  const message = (target: Account, id: string) =>
    db.insert(schema.groupMessage).values({ id, groupId: "g1", userId: target.id, body: "hola", status: "published", scheduledAt: new Date() });
  const statusOf = async (id: string) => (await db.select().from(schema.groupMessage).where(eq(schema.groupMessage.id, id)))[0]?.status;
  const suspend = (target: Account, by: Account) =>
    post(`/api/admin/users/${target.id}/suspend`, { reason: "Insultos en un grupo" }, by);
  const get = async (url: string, by: Account) => (await app.request(new URL(url, origin), { headers: { cookie: by.cookie } })).json();
  await db.insert(schema.group).values({ id: "g1", name: "Ruta 3" });

  await t.test("con Suspensiones, quien reportó puede suspender", async () => {
    for (const [target, reason, id] of [[tito, "acoso", "m1"], [beto, "menor de edad", "m2"]] as const) {
      await message(target, id);
      await report(target, mod, reason);
      assert.equal((await suspend(target, mod)).status, 200);
      assert.notEqual(await statusOf(id), "published");
    }
  });

  await t.test("el pedido de revisión lo responde otra persona, y solo quien reportó sabe por qué", async () => {
    // A Caro la reportó Mod y la suspendió Otra: acá no puede ninguna de las dos
    await report(caro, mod);
    assert.equal((await suspend(caro, otra)).status, 200);
    const [p] = await db.select().from(schema.profile).where(eq(schema.profile.userId, caro.id));
    await db.insert(schema.appeal).values({ id: "a1", userId: caro.id, body: "Quiero que lo revisen", suspendedAt: p.suspendedAt!, suspendedBy: otra.id });
    const seen = async (by: Account) => (await get("/api/admin/appeals", by) as { id: string; reportedByMe: boolean }[]).find((a) => a.id === "a1")!;
    assert.equal((await seen(mod)).reportedByMe, true);
    assert.equal((await seen(otra)).reportedByMe, false);
    const resolve = (by: Account) => post("/api/admin/appeals/a1/resolve", { decision: "lift", response: "Lo revisamos y la levantamos." }, by);
    const res = await resolve(mod);
    assert.equal(res.status, 403);
    assert.match(await res.text(), /la reportaste vos/);
    assert.equal((await resolve(otra)).status, 403);
    await db.insert(schema.staffPermission).values({ userId: ana.id, permission: "appeals" });
    assert.equal((await resolve(ana)).status, 200);
  });

  await t.test("quien reportó tampoco mantiene la suspensión que hizo la app u otra persona", async () => {
    const [gabi, hugo] = [await account("Gabi"), await account("Hugo")];
    const row = async (id: string, by: Account) =>
      (await get("/api/admin/suspended", by) as { id: string; automatic: boolean; preventive: boolean; reportedByMe: boolean }[]).find((s) => s.id === id)!;
    const confirm = (target: Account, by: Account) => post(`/api/admin/users/${target.id}/confirm-suspension`, {}, by);

    // La automática: los reportes siguen abiertos
    await message(gabi, "m7");
    const own = await report(gabi, mod);
    await report(gabi, ana);
    const at = new Date();
    await db.update(schema.profile).set({ suspendedAt: at, suspendReason: "Reportes por acoso" }).where(eq(schema.profile.userId, gabi.id));
    const { AUTO_SUSPENDED } = await import("./autoSuspend.js");
    await db.insert(schema.modAction).values({ id: "auto1", actorId: null, action: AUTO_SUSPENDED, targetId: gabi.id });
    const seen = await row(gabi.id, mod);
    assert.deepEqual([seen.automatic, seen.reportedByMe], [true, true]);
    assert.equal((await row(gabi.id, otra)).reportedByMe, false, "al resto no se le dice quién reportó");
    const res = await confirm(gabi, mod);
    assert.equal(res.status, 403);
    assert.match(await res.text(), /la reportaste vos/);
    await db.insert(schema.appeal).values({ id: "a2", userId: gabi.id, body: "Quiero que lo revisen", suspendedAt: at });
    const uphold = (by: Account) => post("/api/admin/appeals/a2/resolve", { decision: "uphold", response: "La revisamos y se mantiene." }, by);
    assert.equal((await uphold(mod)).status, 403, "tampoco por el pedido de revisión");
    assert.equal((await post(`/api/admin/reports/${own}/dismiss`, {}, mod)).status, 200);
    assert.equal((await confirm(gabi, mod)).status, 403, "descartar el propio no alcanza");
    assert.equal(await statusOf("m7"), "published");
    assert.equal((await confirm(gabi, otra)).status, 200);
    assert.notEqual(await statusOf("m7"), "published");

    // La preventiva que hizo otra persona: al suspender, el reporte quedó cerrado
    const preventer = await account("Iris");
    await db.insert(schema.staffPermission).values({ userId: preventer.id, permission: "reports" });
    await report(hugo, mod, "menor de edad");
    assert.equal((await suspend(hugo, preventer)).status, 200);
    const preventive = await row(hugo.id, mod);
    assert.deepEqual([preventive.preventive, preventive.reportedByMe], [true, true]);
    assert.equal((await confirm(hugo, mod)).status, 403);
    assert.equal((await confirm(hugo, otra)).status, 200);
  });

  await t.test("a la administración general no la frena", async () => {
    const { env } = await import("./env.js");
    env.ADMIN_USER_IDS.push(mod.id);
    const nico = await account("Nico");
    await report(nico, mod, "menor de edad");
    const iris = (await db.select().from(schema.staffPermission)).find((s) => s.permission === "reports" && ![mod.id, otra.id].includes(s.userId))!;
    await db.update(schema.profile).set({ suspendedAt: new Date(), suspendedBy: iris.userId }).where(eq(schema.profile.userId, nico.id));
    await db.insert(schema.modAction).values({ id: "prev1", actorId: iris.userId, action: "Suspendió una cuenta de forma preventiva (menor de edad)", targetId: nico.id });
    assert.equal((await post(`/api/admin/users/${nico.id}/confirm-suspension`, {}, mod)).status, 200);
  });
});
