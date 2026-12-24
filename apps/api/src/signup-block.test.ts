import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/**
 * Bloqueo de registro (signupBlock.ts): una suspensión sin plazo bloquea el mail y, por 7 días, las IP de sus sesiones.
 * En la automática, las IP esperan a que alguien del equipo la mantenga. Una con plazo no bloquea. Al levantarse la
 * suspensión se borra en el momento, y si la cuenta se borra suspendida el mail sigue.
 */
test("después de una suspensión grave no se puede crear otra cuenta con ese mail ni desde esa IP", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-bloqueo-registro-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, NODE_ENV: "test", APP_URL: origin, SMTP_URL: "",
    VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-del-bloqueo-de-registro",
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
  const { env } = await import("./env.js");
  const { adminRoutes } = await import("./routes/admin.js");
  const { blockSignups, confirmSignupBlocks, normalizeEmail, normalizeIp, sweepSignupBlocks } = await import("./signupBlock.js");
  const { deleteAccount } = await import("./deleteAccount.js");

  // Las IP y los mails se comparan normalizados
  assert.equal(normalizeIp("200.1.2.3"), "200.1.2.3");
  assert.equal(normalizeIp("::ffff:200.1.2.3"), "200.1.2.3");
  // IPv6: el bloque /64, se escriba como se escriba
  assert.equal(normalizeIp("2001:db8:1:2::5"), "2001:db8:1:2::/64");
  assert.equal(normalizeIp("2001:0DB8:0001:0002:aaaa:bbbb:cccc:dddd"), "2001:db8:1:2::/64");
  assert.equal(normalizeIp("::1"), "0:0:0:0::/64");
  assert.equal(normalizeIp(""), null);
  assert.equal(normalizeIp("cualquier cosa"), null);
  assert.equal(normalizeIp("1::2::3"), null);
  assert.equal(normalizeEmail(" Ana+Otra@Example.TEST "), "ana@example.test");

  const app = new Hono<AppEnv>();
  app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
  app.route("/api", adminRoutes);

  type Account = { id: string; cookie: string };
  const request = (url: string, init: RequestInit & { account?: Account; ip?: string } = {}) => {
    const headers = new Headers(init.headers);
    headers.set("origin", origin);
    if (init.account) headers.set("cookie", init.account.cookie);
    if (init.ip) headers.set(env.CLIENT_IP_HEADER, init.ip);
    return app.request(new URL(url, origin), { ...init, headers });
  };
  const json = (method: string, body?: unknown) =>
    ({ method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
  const signUp = (email: string, ip: string) => request("/api/auth/sign-up/email", {
    ...json("POST", { name: "Alguien", email, password: "una frase sintética de prueba" }), ip,
  });
  async function account(name: string, ip: string): Promise<Account> {
    const res = await signUp(`${name.toLowerCase()}@example.test`, ip);
    assert.equal(res.status, 200, name);
    const { user } = await res.json() as { user: { id: string } };
    const cookie = res.headers.getSetCookie().map((value) => value.split(";", 1)[0]).join("; ");
    await db.insert(schema.profile).values({ userId: user.id, displayName: name, birthdate: "1990-01-01" });
    return { id: user.id, cookie };
  }
  const suspend = (target: Account, duration?: { unit: "days"; amount: number }) =>
    request(`/api/admin/users/${target.id}/suspend`, { ...json("POST", { reason: "Motivo sintético", duration }), account: mod });
  const blocked = async (res: Response) => res.status === 403 && (await res.json() as { code?: string }).code === "SIGNUP_BLOCKED";

  const mod = await account("Mod", "10.0.0.1");
  await db.insert(schema.staffPermission).values({ userId: mod.id, permission: "sanctions" });
  const tito = await account("Tito", "200.1.1.1");
  const lola = await account("Lola", "200.3.3.3");
  const pepe = await account("Pepe", "2001:db8:5:5::1");
  const rita = await account("Rita", "200.4.4.4");
  const nico = await account("Nico", "200.5.5.5");

  // Una suspensión con plazo no bloquea nada
  assert.equal((await suspend(lola, { unit: "days", amount: 3 })).status, 200);
  assert.equal((await signUp("lola.nueva@example.test", "200.3.3.3")).status, 200);

  // Sin plazo: ni desde su IP con otro mail, ni con su mail (aunque le agregue "+algo") desde otra red
  assert.equal((await suspend(tito)).status, 200);
  assert.ok(await blocked(await signUp("tito.otra@example.test", "200.1.1.1")));
  assert.ok(await blocked(await signUp("Tito+dos@example.test", "181.9.9.9")));
  assert.equal((await signUp("vecina@example.test", "181.9.9.9")).status, 200);

  // No se guarda ni la IP ni el mail: solo huellas
  const rows = await db.select().from(schema.signupBlock).where(eq(schema.signupBlock.userId, tito.id));
  assert.deepEqual(rows.map((r) => r.kind).sort(), ["email", "ip"]);
  assert.ok(rows.every((r) => /^[0-9a-f]{64}$/.test(r.fingerprint)));
  assert.equal(rows.find((r) => r.kind === "email")!.expiresAt, null);
  const days = (rows.find((r) => r.kind === "ip")!.expiresAt!.getTime() - rows[0].suspendedAt.getTime()) / 86_400_000;
  assert.equal(days, 7);

  // La IP vence a los 7 días; el mail sigue
  await db.update(schema.signupBlock).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.signupBlock.kind, "ip"));
  assert.equal((await signUp("tito.tres@example.test", "200.1.1.1")).status, 200);
  assert.ok(await blocked(await signUp("tito+cuatro@example.test", "181.9.9.10")));

  // Al reactivar la cuenta se borra en el momento, sin esperar al barrido
  assert.equal((await request(`/api/admin/users/${tito.id}/unsuspend`, { method: "POST", account: mod })).status, 200);
  assert.equal((await db.select().from(schema.signupBlock).where(eq(schema.signupBlock.userId, tito.id))).length, 0);
  assert.equal((await signUp("tito+cinco@example.test", "181.9.9.11")).status, 200);

  // Automática: el mail queda bloqueado ya, las IP recién cuando alguien del equipo la mantiene
  const autoAt = new Date();
  await db.update(schema.profile).set({ suspendedAt: autoAt, suspendedUntil: null }).where(eq(schema.profile.userId, rita.id));
  await blockSignups(rita.id, autoAt, { ip: "pending" });
  assert.ok(await blocked(await signUp("rita+otra@example.test", "181.9.9.13")));
  assert.equal((await signUp("rita.vecina@example.test", "200.4.4.4")).status, 200);
  await confirmSignupBlocks(rita.id);
  assert.ok(await blocked(await signUp("rita.tres@example.test", "200.4.4.4")));

  // Si la suspensión se levanta por otro camino y la cuenta se borra antes del barrido, no queda nada colgado
  assert.equal((await suspend(nico)).status, 200);
  await db.update(schema.profile).set({ suspendedAt: null }).where(eq(schema.profile.userId, nico.id));
  await deleteAccount(nico.id);
  assert.ok(!(await blocked(await signUp("nico@example.test", "200.5.5.5"))));

  // Un error al guardar el bloqueo no frena la suspensión: se anota y sigue
  const logged = t.mock.method(console, "error", () => {});
  await blockSignups(rita.id, new Date(Number.NaN), { ip: "now" });
  assert.equal(logged.mock.callCount(), 1);
  // Y lo que ya tenía guardado sigue igual: la transacción no dejó nada a medias
  assert.ok(await blocked(await signUp("rita.cuatro@example.test", "200.4.4.4")));

  // IPv6: todo el bloque /64. Si la cuenta se borra suspendida, el bloqueo sigue
  assert.equal((await suspend(pepe)).status, 200);
  assert.ok(await blocked(await signUp("otro@example.test", "2001:db8:5:5:abcd::9")));
  assert.equal((await signUp("otra.red@example.test", "2001:db8:5:6::1")).status, 200);
  await deleteAccount(pepe.id);
  assert.ok(await blocked(await signUp("pepe@example.test", "181.9.9.12")));
  assert.equal(await sweepSignupBlocks(), 0);
});
