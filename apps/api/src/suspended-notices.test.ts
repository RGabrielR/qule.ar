import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

/**
 * A una cuenta suspendida no le llegan avisos al celular: no puede entrar a ver de qué se trata (ver #430).
 * Sus suscripciones quedan, así que cuando la suspensión vence le vuelven a llegar sin hacer nada.
 */
test("cuentas suspendidas: sin avisos mientras dura, y vuelven al vencer", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "qule-suspendida-avisos-"));
  process.env.DATABASE_URL = "";
  process.env.DATA_DIR = dataDir;
  process.env.DATA_KEY = randomBytes(32).toString("base64");
  process.env.NODE_ENV = "test";
  process.env.APP_URL = "http://localhost:3001";
  process.env.SMTP_URL = "";
  process.env.VAPID_PUBLIC_KEY = "";
  process.env.VAPID_PRIVATE_KEY = "";
  process.env.BETTER_AUTH_SECRET = "clave-local-de-pruebas-de-avisos-qule";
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
  const { canNotify } = await import("./push.js");

  async function person(name: string) {
    const id = `cuenta-${name.toLowerCase()}`;
    await db.insert(schema.user).values({ id, name, email: `${name.toLowerCase()}@example.test`, emailVerified: true });
    await db.insert(schema.profile).values({ userId: id, displayName: name, birthdate: "1990-01-01" });
    return id;
  }
  const suspend = (id: string, suspendedUntil: Date | null) =>
    db.update(schema.profile).set({ suspendedAt: new Date(Date.now() - 60_000), suspendedUntil, suspendReason: "Prueba" })
      .where(eq(schema.profile.userId, id));

  const ana = await person("Ana");
  const beto = await person("Beto");
  assert.equal(await canNotify(beto, "mensajes"), true);

  // Suspensión permanente y con plazo: no le llega ningún aviso, ni los que no tienen tipo
  for (const until of [null, new Date(Date.now() + 3_600_000)]) {
    await suspend(beto, until);
    assert.equal(await canNotify(beto), false);
    for (const kind of ["mensajes", "toques", "respuestas", "grupos", "solicitudes"] as const) {
      assert.equal(await canNotify(beto, kind), false, kind);
    }
    assert.equal(await canNotify(ana, "mensajes"), true, "a las demás les siguen llegando");
  }

  // Una suspensión que ya venció no frena nada
  await suspend(beto, new Date(Date.now() - 1000));
  assert.equal(await canNotify(beto, "mensajes"), true);

  // Lo que eligió cada quien se sigue respetando
  await db.update(schema.profile).set({ notifyPrefs: { mensajes: false } }).where(eq(schema.profile.userId, ana));
  assert.equal(await canNotify(ana, "mensajes"), false);
  assert.equal(await canNotify(ana, "toques"), true);
  assert.equal(await canNotify(ana), true);
});
