import { createHash } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { secureHeaders } from "hono/secure-headers";

/**
 * Encabezados de seguridad para todas las respuestas (API y web).
 *
 * - CSP: la página solo carga código y estilos propios (y las fuentes de Google). Si alguien logra meter
 *   HTML en un mensaje o un perfil, el navegador igual no ejecuta scripts que no sean nuestros.
 *   El único script en línea es el del tema en index.html: se permite por su hash, calculado al arrancar.
 * - Nadie puede meter la app dentro de un iframe (clickjacking).
 * - En producción (https), HSTS: el navegador no vuelve a entrar nunca por http.
 * - Permisos del navegador: ubicación y, durante el piloto de audios, micrófono. Solo para la propia app.
 */
export function securityHeaders(appUrl: string, indexHtml: string | null, groupAudioEnabled = false) {
  const url = new URL(appUrl);
  const https = url.protocol === "https:";
  // El chat en vivo usa WebSocket en el mismo dominio
  const ws = `${https ? "wss" : "ws"}://${url.host}`;

  const inlineScripts = indexHtml
    ? [...indexHtml.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
        (m) => `'sha256-${createHash("sha256").update(m[1]).digest("base64")}'`,
      )
    : [];

  return secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", ...inlineScripts],
      // 'unsafe-inline' en estilos: React usa style={…} para tamaños calculados (no ejecuta código)
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      // blob: para la vista previa de fotos y videos antes de subirlos
      imgSrc: ["'self'", "data:", "blob:"],
      mediaSrc: ["'self'", "blob:"],
      connectSrc: ["'self'", ws],
      workerSrc: ["'self'", "blob:"], // El conversor HEIC corre en un worker creado desde el navegador.
      manifestSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"],
      ...(https ? { upgradeInsecureRequests: [] } : {}),
    },
    xFrameOptions: "DENY",
    // Las direcciones internas (/perfil/…, /mensajes/…) no se le pasan a otros sitios
    referrerPolicy: "same-origin",
    strictTransportSecurity: https ? "max-age=31536000; includeSubDomains" : false,
    permissionsPolicy: {
      geolocation: ["self"],
      // Las historias se sacan con la cámara del navegador (features/stories/StoryCameraView.tsx).
      camera: ["self"],
      microphone: groupAudioEnabled ? ["self"] : [],
      payment: [],
      usb: [],
    },
  });
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/**
 * Si entran por otra dirección (www, el túnel provisorio viejo) o por http, los manda al dominio principal con https.
 * Solo en producción (APP_URL con https) y nunca para localhost, así no molesta en desarrollo ni en los chequeos del
 * server. Por http el navegador descarta las cookies seguras: entrar con Google fallaba al volver ("State not
 * persisted correctly") y la sesión no quedaba guardada. El proxy de adelante avisa por dónde entraron con
 * X-Forwarded-Proto; si no lo manda, no se redirige por eso.
 */
export function canonicalRedirect(appUrl: string): MiddlewareHandler {
  const canonical = new URL(appUrl);
  return async (c, next) => {
    if (canonical.protocol !== "https:") return next();
    const host = (c.req.header("host") ?? "").replace(/:\d+$/, "").toLowerCase();
    if (!host || LOCAL_HOSTS.has(host)) return next();
    const plainHttp = c.req.header("x-forwarded-proto")?.split(",")[0].trim().toLowerCase() === "http";
    if (host === canonical.hostname && !plainHttp) return next();
    const { pathname, search } = new URL(c.req.url);
    // 301 para GET; 308 para el resto, así un POST sigue siendo POST
    const status = c.req.method === "GET" || c.req.method === "HEAD" ? 301 : 308;
    return c.redirect(`${canonical.origin}${pathname}${search}`, status);
  };
}

/**
 * Los pedidos que cambian algo (todo lo que no es GET, HEAD u OPTIONS) solo se aceptan desde la propia app.
 * La cookie de sesión es SameSite=Lax: frena a otros sitios, pero no a un subdominio, que para el navegador es el
 * mismo sitio. El navegador manda Origin en estos pedidos y una página no lo puede cambiar. Si no viene, se mira
 * Sec-Fetch-Site; sin ninguno de los dos no es un navegador (un script o un chequeo) y no hay sesión ajena que usar.
 * Solo en producción (APP_URL con https): en desarrollo se entra por localhost, 127.0.0.1 o la IP de la red.
 */
export function sameOriginWrites(appUrl: string): MiddlewareHandler {
  const canonical = new URL(appUrl);
  return async (c, next) => {
    if (canonical.protocol !== "https:" || ["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
    const origin = c.req.header("origin");
    const site = c.req.header("sec-fetch-site");
    const own = origin !== undefined ? origin === canonical.origin : !site || site === "same-origin" || site === "none";
    if (!own) return c.json({ error: "Este pedido no salió de la app. Recargá y probá de nuevo." }, 403);
    return next();
  };
}
