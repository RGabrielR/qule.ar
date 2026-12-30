import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { Hono } from "hono";
import type { AppEnv } from "./lib.js";

/**
 * Suspensión corta: con el permiso Reportes, sin Suspensiones, se puede suspender por hasta 3 días ante un reporte
 * abierto que haya mandado otra persona. No sirve para plazos largos, para el equipo ni ante un posible menor.
 */
test("con el permiso Reportes se puede suspender por un plazo corto", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-corta-"));
  const origin = "http://localhost:3001";
  Object.assign(process.env, {
    DATABASE_URL: "", DATA_DIR: dataDir, DATA_KEY: randomBytes(32).toString("base64"), NODE_ENV: "test", APP_URL: origin,
    SMTP_URL: "", VAPID_PUBLIC_KEY: "", VAPID_PRIVATE_KEY: "", BETTER_AUTH_SECRET: "clave-local-de-pruebas-suspension-corta",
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
  const [mod, ana, tito, equipo] = [await account("Mod"), await account("Ana"), await account("Tito"), await account("Equipo")];
  await db.insert(schema.staffPermission).values([
    { userId: mod.id, permission: "reports" }, { userId: equipo.id, permission: "suggestions" },
    // Ser dev no protege; moderar sí, aunque además sea dev
    { userId: equipo.id, permission: "dev" }, { userId: tito.id, permission: "dev" },
  ]);
  let n = 0;
  const report = async (target: Account, reporter: Account | null, reason = "acoso") => {
    const id = `r${++n}`;
    await db.insert(schema.report).values({ id, reporterId: reporter?.id ?? null, targetUserId: target.id, targetName: "x", reason });
    return id;
  };
  const suspend = (target: Account, duration?: { unit: string; amount: number }) =>
    post(`/api/admin/users/${target.id}/suspend`, { reason: "Insultos en un grupo", duration }, mod);
  const profileOf = async (a: Account) => (await db.select().from(schema.profile).where(eq(schema.profile.userId, a.id)))[0];
  const days = (amount: number) => ({ unit: "days", amount });

  assert.equal((await suspend(tito, days(2))).status, 403, "sin un reporte abierto no se puede");
  const own = await report(tito, mod);
  assert.equal((await suspend(tito, days(2))).status, 403, "con un reporte propio tampoco");
  await db.insert(schema.reportMute).values({ userId: ana.id, mutedBy: equipo.id });
  const real = await report(tito, ana);
  assert.equal((await suspend(tito, days(2))).status, 403, "ni con uno de una cuenta cuyos reportes no cuentan");
  await db.delete(schema.reportMute);

  for (const duration of [days(4), { unit: "hours", amount: 73 }, { unit: "months", amount: 1 }]) {
    const res = await suspend(tito, duration);
    assert.equal(res.status, 403, JSON.stringify(duration));
    assert.match(await res.text(), /hasta 3 días/);
  }
  assert.equal((await suspend(tito)).status, 403, "permanente, no");
  const minor = await report(tito, ana, "menor de edad");
  assert.equal((await suspend(tito, days(1))).status, 400, "ante un posible menor no hay plazo");
  await db.delete(schema.report).where(eq(schema.report.id, minor));
  assert.equal((await profileOf(tito)).suspendedAt, null);

  await report(equipo, ana);
  assert.equal((await suspend(equipo, days(1))).status, 403, "al equipo lo suspende la administración general");

  await db.insert(schema.group).values({ id: "g1", name: "Ruta 3" });
  await db.insert(schema.groupMessage).values({ id: "m1", groupId: "g1", userId: tito.id, body: "hola", status: "published", scheduledAt: new Date() });
  assert.equal((await suspend(tito, days(3))).status, 200);
  const p = await profileOf(tito);
  assert.equal(p.suspendedUntil!.getTime() - p.suspendedAt!.getTime(), 3 * 24 * 3_600_000);
  assert.equal(p.suspendedBy, mod.id);
  const [message] = await db.select().from(schema.groupMessage).where(eq(schema.groupMessage.id, "m1"));
  assert.equal(message.status, "published", "conserva su contenido");
  const reports = await db.select().from(schema.report).where(eq(schema.report.targetUserId, tito.id));
  assert.deepEqual(reports.map((r) => [r.id, r.status]).sort(), [[own, "actioned"], [real, "actioned"]].sort());
  const [log] = await db.select().from(schema.modAction).where(eq(schema.modAction.targetId, tito.id));
  assert.equal(log.action, "Suspendió una cuenta");
  assert.match(log.details ?? "", /Duración: 72 horas/);

  // Al vencer hace falta un reporte nuevo: no se puede encadenar con el mismo
  await db.update(schema.profile).set({ suspendedAt: null, suspendedUntil: null }).where(eq(schema.profile.userId, tito.id));
  assert.equal((await suspend(tito, days(3))).status, 403);
  assert.equal((await post(`/api/admin/users/${tito.id}/unsuspend`, {}, mod)).status, 403, "reactivar sigue pidiendo Suspensiones");
});
