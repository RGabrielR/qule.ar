import type { MiddlewareHandler } from "hono";

/**
 * Deja en el registro por qué no se pudo entrar con Google, para encontrar las fallas que no se ven desde el server.
 * Solo el motivo, el tipo de navegador en general y si llegaron las cookies. Nunca la IP, el navegador completo, el
 * contenido de las cookies ni nada de la cuenta.
 */
export const logGoogleFailures: MiddlewareHandler = async (c, next) => {
  await next();
  const location = c.res.headers.get("location");
  if (!location) return;
  const error = new URL(location, "http://localhost").searchParams.get("error");
  // Cancelar en Google no es una falla
  if (!error || error === "access_denied") return;
  // El motivo puede venir en la dirección, que escribe cualquiera: solo se anota si parece un código
  const reason = /^[a-z_]{1,50}$/i.test(error) ? error : "otro";
  const cookies = c.req.header("cookie") ?? "";
  const yesNo = (name: string) => (cookies.includes(`better-auth.${name}=`) ? "sí" : "no");
  console.warn(`Entrar con Google falló: ${reason} | navegador: ${browserKind(c.req.header("user-agent") ?? "")} | cookie del intento: ${yesNo("state")} | sesión abierta: ${yesNo("session_token")}`);
};

const BROWSERS: [RegExp, string][] = [
  [/Instagram|FBAN|FBAV|FB_IAB|Twitter|BytedanceWebview|musical_ly|Line\//i, "dentro de otra app"],
  [/; wv\)/, "dentro de otra app"],
  [/SamsungBrowser/, "Samsung"],
  [/Firefox|FxiOS/, "Firefox"],
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\/|Opera/, "Opera"],
  [/Chrome|CriOS/, "Chrome"],
  // La app agregada a la pantalla de inicio del iPhone no dice "Version/", que Safari sí
  [/Version\/.*Safari/, "Safari"],
  [/iPhone|iPad/, "app instalada"],
];

/** El navegador a grandes rasgos: "Android, Chrome". Son pocas opciones, así que no sirve para identificar a nadie. */
export function browserKind(userAgent: string): string {
  const system = /iPhone|iPad|iPod/.test(userAgent) ? "iPhone" : /Android/.test(userAgent) ? "Android" : "compu u otro";
  return `${system}, ${BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? "otro"}`;
}
