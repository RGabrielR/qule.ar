import { auth } from "./auth.js";
import { rememberedSession } from "./sessionCache.js";

/** La sesión de un pedido, recordada un minuto (ver sessionCache.ts), o null si no hay. */
export const sessionFor = (headers: Headers) =>
  rememberedSession(headers.get("cookie") ?? undefined, () => auth.api.getSession({ headers }));
