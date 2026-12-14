import type { Context, MiddlewareHandler } from "hono";

/**
 * Anota cada paso de entrar con Google (empezó, entró o falló), para encontrar en qué navegadores falla y por qué.
 * Solo el motivo, el tipo de navegador en general y cómo llegaron las cookies. Nunca la IP, el navegador completo, el
 * contenido de las cookies ni nada de la cuenta.
 *
 * Cómo leer una falla state_mismatch:
 * - intento vigente, cookie no: volvió en otro navegador, o el suyo perdió la cookie.
 * - intento vigente, cookie de otro intento: empezó dos veces y terminó la primera.
 * - intento vigente, cookie igual: es un error nuestro (la firma de la cookie).
 * - intento vencido o usado: tardó más de 10 minutos o recargó. Con la sesión abierta, ya había entrado.
 */
export const logGoogleLogin: MiddlewareHandler = async (c, next) => {
  await next();
  const browser = `navegador: ${browserKind(c.req.header("user-agent") ?? "")}`;
  if (c.req.path.endsWith("/sign-in/social")) {
    if (c.res.ok) console.log(`Google empezó | ${browser}`);
    return;
  }
  const location = c.res.headers.get("location");
  if (!location) return;
  const params = new URL(location, "http://localhost").searchParams;
  const error = params.get("error");
  if (!error) return console.log(`Google entró | ${browser}`);
  // Cancelar en Google no es una falla
  if (error === "access_denied") return;
  // El motivo puede venir en la dirección, que escribe cualquiera: solo se anota si parece un código
  const reason = /^[a-z_]{1,50}$/i.test(error) ? error : "otro";
  const attempt = params.has(UNKNOWN_ATTEMPT) ? "vencido o usado" : "vigente";
  const session = /better-auth\.session_token=/.test(c.req.header("cookie") ?? "") ? "sí" : "no";
  console.warn(`Google falló: ${reason} | ${browser} | intento: ${attempt} | cookie: ${attemptCookie(c)} | sesión abierta: ${session}`);
};

/** Va en la dirección de vuelta cuando no se encuentra el intento (ver onAPIError en auth.ts). */
export const UNKNOWN_ATTEMPT = "intento-perdido";

/** La cookie guarda el mismo código que vuelve en la dirección, seguido de la firma. */
function attemptCookie(c: Context) {
  const cookie = /better-auth\.state=([^;]*)/.exec(c.req.header("cookie") ?? "")?.[1];
  if (!cookie) return "no";
  return cookie.split(".")[0] === c.req.query("state") ? "igual" : "de otro intento";
}

const BROWSERS: [RegExp, string][] = [
  [/Instagram|FBAN|FBAV|FB_IAB|Twitter|BytedanceWebview|musical_ly|Line\//i, "dentro de otra app"],
  [/; wv\)/, "dentro de otra app"],
  [/SamsungBrowser/, "Samsung"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Chrome|CriOS/, "Chrome"],
  // La app agregada a la pantalla de inicio del iPhone no dice "Version/", que Safari sí. Otras apps tampoco
  [/Version\/.*Safari/, "Safari"],
  [/iPhone|iPad/, "app instalada u otra app"],
];

/** El navegador a grandes rasgos: "Android, Chrome". Son pocas opciones, así que no sirve para identificar a nadie. */
export function browserKind(userAgent: string): string {
  const system = /iPhone|iPad|iPod/.test(userAgent) ? "iPhone" : /Android/.test(userAgent) ? "Android" : "compu u otro";
  return `${system}, ${BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "otro"}`;
}
