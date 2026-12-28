import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/**
 * Quien reporta no decide (discusión #523): para suspender hace falta el reporte de otra persona, y la revisión tampoco
 * la resuelve quien reportó. Ante un posible menor se suspende en el momento, pero lo público espera a otra persona.
 */
test("quien reporta no decide la medida", async (t) => {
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
  const [mod, otra, ana, tito, beto, caro, dani, edu, fede] = [
    await account("Mod"), await account("Otra"), await account("Ana"), await account("Tito"), await account("Beto"), await account("Caro"),
    await account("Dani"), await account("Edu"), await account("Fede"),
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
  const suspend = (target: Account, by: Account, duration?: { unit: string; amount: number }) =>
    post(`/api/admin/users/${target.id}/suspend`, { reason: "Insultos en un grupo", duration }, by);
  const get = async (url: string, by: Account) => (await app.request(new URL(url, origin), { headers: { cookie: by.cookie } })).json();
  await db.insert(schema.group).values({ id: "g1", name: "Ruta 3" });

  await t.test("con Suspensiones, hace falta un reporte de otra persona", async () => {
    await message(tito, "m1");
    const own = await report(tito, mod);
    for (const duration of [undefined, { unit: "days", amount: 2 }]) {
      const res = await suspend(tito, mod, duration);
      assert.equal(res.status, 403);
      assert.match(await res.text(), /la reportaste vos/);
    }
    assert.equal((await post(`/api/admin/reports/${own}/dismiss`, {}, mod)).status, 200);
    assert.equal((await suspend(tito, mod)).status, 403, "descartar antes el propio no alcanza");
    await report(tito, ana);
    assert.equal((await suspend(tito, mod)).status, 200, "con un reporte de otra persona, sí");
    assert.notEqual(await statusOf("m1"), "published");
  });

  await t.test("quien no reportó suspende como siempre si hay un reporte de otra persona", async () => {
    await message(caro, "m3");
    await report(caro, mod);
    assert.equal((await suspend(caro, otra)).status, 200);
    assert.notEqual(await statusOf("m3"), "published");
  });

  await t.test("sin reportes de otra persona se puede, pero la confirma alguien más y hasta entonces no se borra nada", async () => {
    type Row = { id: string; unreported: boolean; preventive: boolean; suspendedByMe: boolean };
    const row = async (id: string, by: Account) => (await get("/api/admin/suspended", by) as Row[]).find((s) => s.id === id)!;
    const confirm = (target: Account, by: Account) => post(`/api/admin/users/${target.id}/confirm-suspension`, {}, by);
    await message(dani, "m4");
    assert.equal((await suspend(dani, mod)).status, 200);
    assert.equal(await statusOf("m4"), "published");
    const seen = await row(dani.id, mod);
    assert.deepEqual([seen.unreported, seen.preventive, seen.suspendedByMe], [true, false, true]);
    assert.equal((await confirm(dani, mod)).status, 403);
    assert.equal((await confirm(dani, otra)).status, 200);
    assert.notEqual(await statusOf("m4"), "published");
    assert.equal((await row(dani.id, otra)).unreported, false);
    // Con un plazo también la confirma otra persona, y no se borra nada porque la cuenta vuelve
    await message(edu, "m5");
    assert.equal((await suspend(edu, mod, { unit: "days", amount: 10 })).status, 200);
    assert.equal((await row(edu.id, otra)).unreported, true);
    assert.equal((await confirm(edu, otra)).status, 200);
    assert.equal(await statusOf("m5"), "published");
  });

  await t.test("un reporte ajeno por otro motivo no reemplaza la revisión de un posible menor", async () => {
    await message(fede, "m6");
    await report(fede, mod, "menor de edad");
    await report(fede, ana, "spam");
    assert.equal((await suspend(fede, mod)).status, 200);
    assert.equal(await statusOf("m6"), "published");
    assert.equal((await post(`/api/admin/users/${fede.id}/confirm-suspension`, {}, otra)).status, 200);
    assert.notEqual(await statusOf("m6"), "published");
  });

  await t.test("ante un posible menor suspende igual, y lo público se borra cuando otra persona la mantiene", async () => {
    await message(beto, "m2");
    await report(beto, mod, "menor de edad");
    assert.equal((await suspend(beto, mod, { unit: "days", amount: 1 })).status, 400, "sin plazo");
    assert.equal((await suspend(beto, mod)).status, 200);
    assert.equal(await statusOf("m2"), "published");
    const row = (await get("/api/admin/suspended", mod) as { id: string; preventive: boolean; suspendedByMe: boolean }[]).find((s) => s.id === beto.id)!;
    assert.deepEqual([row.preventive, row.suspendedByMe], [true, true]);
    assert.equal((await post(`/api/admin/users/${beto.id}/confirm-suspension`, {}, mod)).status, 403);
    assert.equal(await statusOf("m2"), "published");
    assert.equal((await post(`/api/admin/users/${beto.id}/confirm-suspension`, {}, otra)).status, 200);
    assert.notEqual(await statusOf("m2"), "published");
  });

  await t.test("el pedido de revisión lo responde otra persona, y solo quien reportó sabe por qué", async () => {
    // A Caro la reportó Mod y la suspendió Otra: acá no puede ninguna de las dos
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

  await t.test("la administración general puede siempre", async () => {
    const { env } = await import("./env.js");
    env.ADMIN_USER_IDS.push(mod.id);
    await report(ana, mod);
    assert.equal((await suspend(ana, mod)).status, 200);
  });
});
