import { isSuspended } from "./suspensionStatus.js";
import { eq } from "drizzle-orm";
import { createMiddleware } from "hono/factory";
import { HTTPException } from "hono/http-exception";
import { db, schema } from "./db/index.js";
import type { AppEnv } from "./lib.js";
import { sessionFor } from "./session.js";
import { needsEmailVerification } from "./verification.js";

/**
 * Atajos para /api/files, el pedido más repetido de la app: una grilla de Gente son 60 fotos.
 * Antes, cada foto buscaba la sesión, el perfil y de qué era el archivo: entre 4 y 6 consultas a la base.
 *
 * - La sesión se recuerda un minuto, como en el resto de la API (ver sessionCache.ts). Acá, además, se recuerda si la
 *   cuenta está suspendida. Cerrar sesión, suspender o borrar la cuenta cortan el acceso al toque.
 * - Las fotos públicas (de perfil o de un grupo activo) se recuerdan un minuto. Al borrarlas, pasarlas al
 *   álbum privado o dar de baja el grupo se olvidan al toque en todos los procesos (forgetFile).
 * - Las privadas, las de mensajes y los videos se chequean siempre, como antes.
 */

/** Como requireUser, pero sin leer el perfil en cada pedido. Solo deja `user`: /files no usa el perfil. */
export const requireUserForFiles = createMiddleware<AppEnv>(async (c, next) => {
  const s = await sessionFor(c.req.raw.headers);
  if (!s) throw new HTTPException(401, { message: "Tenés que iniciar sesión" });
  if (needsEmailVerification(s.user)) throw new HTTPException(403, { message: "Confirmá tu mail primero" });
  s.suspension ??= db.select({ suspendedAt: schema.profile.suspendedAt, suspendedUntil: schema.profile.suspendedUntil }).from(schema.profile)
    .where(eq(schema.profile.userId, s.user.id)).then(([p]) => p);
  const suspension = await s.suspension.catch((error) => {
    s.suspension = undefined; // falló la base: que el próximo pedido lo intente de nuevo
    throw error;
  });
  if (isSuspended(suspension)) throw new HTTPException(403, { message: "Tu cuenta está suspendida" });
  c.set("user", s.user);
  await next();
});

export { forgetFile, isKnownPublic, rememberPublic } from "./fileCache.js";
