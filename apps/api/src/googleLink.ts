import { and, eq } from "drizzle-orm";
import { db, schema } from "./db/index.js";
import { forgetSessions } from "./sessionCache.js";

/**
 * Alguien entra con Google y ya hay una cuenta con ese mail, creada con contraseña y sin confirmar. Google confirmó que
 * el mail es suyo, así que la cuenta también: entra directo. Pero la contraseña la pudo haber puesto otra persona que
 * registró antes ese mail. Por eso, antes de unirla, se borran las formas de entrar que había, se cierran las sesiones
 * y se sacan los avisos de otros dispositivos. Quien quiera una contraseña la crea con "¿Te olvidaste la contraseña?".
 *
 * Va antes de guardar la cuenta de Google: si algo falla, no se une nada y la contraseña de otro no queda adentro.
 * Better Auth ya comprobó que Google tenga el mail confirmado (si no, no une las cuentas). Ver auth.ts.
 */
export async function claimUnverifiedAccount(userId: string) {
  const claimed = await db.transaction(async (tx) => {
    const [unverified] = await tx.select({ id: schema.user.id }).from(schema.user)
      .where(and(eq(schema.user.id, userId), eq(schema.user.emailVerified, false))).for("update");
    if (!unverified) return false;
    await tx.delete(schema.account).where(eq(schema.account.userId, userId));
    await tx.delete(schema.session).where(eq(schema.session.userId, userId));
    await tx.delete(schema.pushSubscription).where(eq(schema.pushSubscription.userId, userId));
    return true;
  });
  if (!claimed) return;
  // Las sesiones se borraron directo en la base: que ningún proceso las siga recordando (ver sessionCache.ts)
  forgetSessions(userId);
  // realtime.ts importa auth.ts: se carga acá para no armar un círculo al arrancar
  (await import("./realtime.js")).disconnectUser(userId);
}
