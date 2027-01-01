import cluster from "node:cluster";
import { existsSync, readFileSync } from "node:fs";
import type { Server as HttpServer } from "node:http";
import path from "node:path";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { auth } from "./auth.js";
import { closeDb, db, runMigrations, schema } from "./db/index.js";
import { encryptLegacyHealth } from "./db/health.js";
import { encryptLegacyMessages } from "./db/messages.js";
import { checkDataKey } from "./crypt.js";
import { env } from "./env.js";
import { APP_NAME } from "./brand.js";
import type { AppEnv } from "./lib.js";
import { attachRealtime } from "./realtime.js";
import { groupRoutes } from "./routes/groups.js";
import { meRoutes } from "./routes/me.js";
import { socialRoutes } from "./routes/social.js";
import { nearbyRoutes } from "./routes/nearby.js";
import { premiumRoutes } from "./routes/premium.js";
import { adminRoutes } from "./routes/admin.js";
import { toqueRoutes } from "./routes/toques.js";
import { appealRoutes } from "./routes/appeals.js";
import { linkRoutes } from "./routes/links.js";
import { startLinkLists } from "./linkSafety.js";
import { wrappedRoutes } from "./routes/wrapped.js";
import { metricsRoutes } from "./routes/metrics.js";
import { saveDailyMetrics } from "./metrics.js";
import { countTrips, FLUSH_MS, flushTrips, sweepTrips } from "./trips.js";
import { flushTimings, sweepTimings } from "./timings.js";
import { storyRoutes } from "./routes/stories.js";
import { suggestionRoutes } from "./routes/suggestions.js";
import { devRoutes } from "./routes/devs.js";
import { paraYaRoutes } from "./routes/paraYa.js";
import { startRoutes } from "./routes/start.js";
import { sweepParaYa } from "./paraYa.js";
import { canonicalRedirect, sameOriginWrites, securityHeaders } from "./security.js";
import { logGoogleLogin } from "./googleLogin.js";
import { limitApiBody } from "./requestBody.js";
import { sweepExpiredPhotos } from "./expiring.js";
import { sweepExpiredStories } from "./stories.js";
import { sweepPendingDeletions } from "./deletions.js";
import { isEvidence, purgeRemovedGroups, scanExistingGroups } from "./moderation.js";
import { enableGroupPhotos } from "./groupPhotoRollout.js";
import { sweepGroups } from "./groupCleanup.js";
import { restNochebuenaGroup } from "./nochebuenaRest.js";
import { runAutoSuspensions } from "./autoSuspend.js";
import { sweepSignupBlocks } from "./signupBlock.js";
import { EXPIRE_EVERY_MINUTES, expireSuspensions } from "./expireSuspensions.js";
import { signalReady } from "./shared.js";
import { explicitMode, startExplicitQueue } from "./explicit/index.js";
import { audioEnabled } from "./storage.js";

checkDataKey();

// Con varios procesos (ver cluster.ts), lo que no se puede repetir lo hace solo el líder: migrar la base,
// las tareas cada tanto y publicar los mensajes en cola. Con un solo proceso, este es el líder.
const leader = !cluster.isWorker || process.env.LEADER === "1";
/** Se corta al apagar: frena las tareas largas en segundo plano. */
const stopping = new AbortController();

if (leader) {
  if (!env.DATABASE_URL || env.MIGRATE_ON_STARTUP) await runMigrations();
  const encryptedProfiles = await encryptLegacyHealth(db);
  if (encryptedProfiles) console.log(`Datos de salud cifrados: ${encryptedProfiles} perfiles`);
  // Mensajes privados y copias de reportes de antes del cifrado: de a tandas y en segundo plano
  void encryptLegacyMessages(db)
    .then((n) => n && console.log(`Mensajes cifrados: ${n}`))
    .catch((e) => console.error("encryptLegacyMessages", e));

  // Fotos temporales ya vistas: se borran al arrancar (por si el API se reinició justo después de abrir una) y cada minuto
  await sweepExpiredPhotos().catch((e) => console.error("sweepExpiredPhotos", e));
  setInterval(() => sweepExpiredPhotos().catch((e) => console.error("sweepExpiredPhotos", e)), 60_000).unref();
  // Historias: a las 24 h dejan de servirse y se borran el archivo y la fila
  await sweepExpiredStories().catch((e) => console.error("sweepExpiredStories", e));
  setInterval(() => sweepExpiredStories().catch((e) => console.error("sweepExpiredStories", e)), 60_000).unref();

  // Archivos que no se pudieron borrar: se reintenta en segundo plano, así un almacenamiento caído no frena el arranque
  const sweepDeletions = () => sweepPendingDeletions(50, undefined, new Date(), isEvidence)
    .then(({ failed }) => { if (failed) console.warn(`Borrados pendientes: ${failed} archivo(s) para reintentar`); })
    .catch((e) => console.error("sweepPendingDeletions", e));
  void sweepDeletions();
  setInterval(sweepDeletions, 60_000).unref();

  // "Para ya" que ya terminaron: se borran el texto y las fotos
  await sweepParaYa().catch((e) => console.error("sweepParaYa", e));
  setInterval(() => sweepParaYa().catch((e) => console.error("sweepParaYa", e)), 60_000).unref();

  // Grupos dados de baja hace más de 90 días: se borran del todo (sus reportes conservan la copia)
  await purgeRemovedGroups().catch((e) => console.error("purgeRemovedGroups", e));
  // Grupos que ya existían con nombres que ahora no se permiten: van a moderación (no se repite si ya se revisó)
  await scanExistingGroups().catch((e) => console.error("scanExistingGroups", e));
  setInterval(() => purgeRemovedGroups().catch((e) => console.error("purgeRemovedGroups", e)), 6 * 3_600_000).unref();
  // Grupos que quedaron sin nadie o sin mensajes hace 90 días: se cierran solos (avisando antes; ver groupCleanup.ts)
  const groupSweep = () => sweepGroups().then((n) => n && console.log(`Grupos cerrados por falta de uso: ${n}`))
    .catch((e) => console.error("sweepGroups", e));
  setInterval(groupSweep, 6 * 3_600_000).unref();
  // "Nadie brinda solo", pasada cada noche de las fiestas: se vacía y descansa hasta la próxima (ver nochebuenaRest.ts)
  const festiveRest = () => restNochebuenaGroup()
    .then((r) => r && console.log(`Nadie brinda solo se vació: ${r.messages} mensajes (${r.kept} quedan como prueba)`))
    .catch((e) => console.error("restNochebuenaGroup", e));
  await festiveRest();
  // Cada minuto, para que se vacíe a la hora que avisó el chat. Si no es momento, ni consulta la base
  setInterval(festiveRest, 60_000).unref();

  // Grupos que ya tienen el tamaño y la antigüedad para mandar fotos (ver groupPhotoRollout.ts)
  if (env.GROUP_PHOTO_AUTO) {
    const groupPhotos = () => enableGroupPhotos().then((n) => n && console.log(`Grupos con fotos nuevos: ${n}`))
      .catch((e) => console.error("enableGroupPhotos", e));
    await groupPhotos();
    setInterval(groupPhotos, 3_600_000).unref();
  }

  // Cuentas reportadas por lo mismo por varias personas, sin que nadie lo revise en un día: se suspenden solas
  const autoSuspend = () => runAutoSuspensions()
    .then((n) => n && console.log(`Suspensiones automáticas: ${n}`))
    .catch((e) => console.error("runAutoSuspensions", e));
  await autoSuspend();
  setInterval(autoSuspend, 15 * 60_000).unref();

  // El acceso vuelve al vencer el plazo. La grilla vuelve a mostrar la cuenta cuando se limpia la suspensión.
  const clearExpired = () => expireSuspensions().catch((e) => console.error("expireSuspensions", e));
  await clearExpired();
  setInterval(clearExpired, EXPIRE_EVERY_MINUTES * 60_000).unref();

  // Bloqueos de registro vencidos o de suspensiones que ya se levantaron: se borran (ver signupBlock.ts)
  const signupBlocks = () => sweepSignupBlocks().catch((e) => console.error("sweepSignupBlocks", e));
  await signupBlocks();
  setInterval(signupBlocks, 6 * 3_600_000).unref();

  // Los números de la app: una vez por día, de madrugada (ver metrics.ts)
  const oldTrips = async () => {
    await sweepTrips().catch((e) => console.error("sweepTrips", e));
    await sweepTimings().catch((e) => console.error("sweepTimings", e));
  };
  void oldTrips();
  setInterval(oldTrips, 24 * 3_600_000).unref();
  const metrics = () => saveDailyMetrics().then((saved) => saved && console.log("Números del día calculados"))
    .catch((e) => console.error("saveDailyMetrics", e));
  void metrics();
  setInterval(metrics, 3_600_000).unref();

  // Fotos explícitas: en desarrollo y en las pruebas, el modelo corre acá. En producción, en su propio contenedor
  // (ver src/explicitWorker.ts y docs/DEPLOY.md). Nunca frena el arranque.
  const explicit = explicitMode();
  if (explicit !== "off") {
    void startExplicitQueue(explicit, stopping.signal).catch((e) => console.error("Fotos explícitas", e));
  }

  // El chat general existe siempre
  const [general] = await db.select().from(schema.group).where(eq(schema.group.isGeneral, true));
  if (!general) {
    await db.insert(schema.group).values({
      id: "general",
      name: "General",
      description: "El chat de toda la app, en modo lento para que nadie lo acapare.",
      isGeneral: true,
    });
  }
}

// Cada proceso suma lo que contó (ver trips.ts y timings.ts)
async function flushCounts() {
  await flushTrips().catch((e) => console.error("flushTrips", e));
  await flushTimings().catch((e) => console.error("flushTimings", e));
}
setInterval(flushCounts, FLUSH_MS).unref();

// Listas de sitios de phishing para los links de los chats: el líder las baja, todos las leen (ver linkSafety.ts)
startLinkLists(leader);

const app = new Hono<AppEnv>();

// Encabezados de seguridad en todas las respuestas (ver security.ts). La CSP necesita el index.html compilado
// para permitir, por su hash, el único script en línea (el del tema).
const indexPath = path.join(env.WEB_DIST, "index.html");
// Los íconos de la app (icon-192.png…) se pueden mostrar desde otros sitios: el logo de los mails sale de acá
// y los clientes de mail web lo cargan desde su propio dominio. Son imágenes públicas, no exponen nada.
// Va antes de securityHeaders para correr después que él y ganarle al "same-origin" que pone por defecto.
app.use("/icon-*", async (c, next) => {
  await next();
  if (/^\/icon-[\w-]+\.png$/.test(c.req.path)) c.res.headers.set("Cross-Origin-Resource-Policy", "cross-origin");
});
app.use("*", securityHeaders(env.APP_URL, existsSync(indexPath) ? readFileSync(indexPath, "utf8") : null, audioEnabled));

// Si entran por otra dirección (www, el túnel provisorio viejo) o por http, van al dominio principal con https (ver security.ts)
app.use("*", canonicalRedirect(env.APP_URL));

// Va primero, para contar también lo que corta el tope de tamaño (ver trips.ts)
app.use("/api/*", countTrips);
// Antes que todo lo demás del API, login incluido: solo lo cuenta countTrips
app.use("/api/*", sameOriginWrites(env.APP_URL));
app.use("/api/*", limitApiBody);
app.use("/api/auth/sign-in/social", logGoogleLogin);
app.use("/api/auth/callback/google", logGoogleLogin);
app.on(["GET", "POST"], "/api/auth/*", (c) => auth.handler(c.req.raw));
app.route("/api", meRoutes);
app.route("/api", groupRoutes);
app.route("/api", socialRoutes);
app.route("/api", nearbyRoutes);
app.route("/api", premiumRoutes);
app.route("/api", adminRoutes);
app.route("/api", toqueRoutes);
app.route("/api", appealRoutes);
app.route("/api", linkRoutes);
app.route("/api", wrappedRoutes);
app.route("/api", storyRoutes);
app.route("/api", suggestionRoutes);
app.route("/api", devRoutes);
app.route("/api", paraYaRoutes);
app.route("/api", startRoutes);
app.route("/api", metricsRoutes);
app.all("/api/*", (c) => c.json({ error: "No existe" }, 404));

// En producción el API también sirve la web compilada (un solo proceso, un solo puerto)
if (existsSync(env.WEB_DIST)) {
  const index = readFileSync(path.join(env.WEB_DIST, "index.html"), "utf8");
  // El aviso va en la página de inicio, que siempre llega del servidor: Cloudflare no la guarda
  if (!env.SAVED_APP) app.use("/", async (c, next) => { await next(); c.header("X-Saved-App", "off"); });
  app.use("/*", serveStatic({
    root: path.relative(process.cwd(), env.WEB_DIST),
    onFound: (p, c) => {
      // Los assets con hash y las reacciones con su versión (?v=) se cachean para siempre; el resto, no
      const versioned = p.includes("/assets/") || (p.includes("/reacciones/") && Boolean(c.req.query("v")));
      c.header("Cache-Control", versioned ? "public, max-age=31536000, immutable" : "no-cache");
    },
  }));
  // Rutas de la app (SPA): todo lo demás devuelve index.html
  app.get("*", (c) => c.html(index, 200, { "Cache-Control": "no-cache" }));
}

app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  if (err && typeof err === "object" && "issues" in err) return c.json({ error: "Datos inválidos" }, 400);
  console.error(err);
  return c.json({ error: "Algo salió mal" }, 500);
});

const server = serve({ fetch: app.fetch, port: env.PORT }, (info) => {
  const who = cluster.isWorker ? ` (proceso ${cluster.worker?.id}${leader ? ", líder" : ""})` : "";
  console.log(`${APP_NAME} API escuchando en http://localhost:${info.port}${who}`);
  signalReady();
});
attachRealtime(server as HttpServer, { publishQueued: leader });

// Apagado ordenado: dejar de recibir pedidos y cerrar la base antes de salir.
// - Producción: docker stop manda SIGTERM, y así se cierran bien las conexiones a Postgres.
// - Desarrollo: Ctrl+C (SIGINT), o el pedido "shutdown" que manda scripts/dev.mjs antes de reiniciar.
//   Sin esto, la base local (PGlite) a veces queda dañada y no vuelve a abrir. En Windows las señales
//   matan el proceso sin dejarlo limpiar, por eso el reinicio se pide por IPC.
let closing = false;
async function shutdown(signal: string) {
  if (closing) return;
  closing = true;
  console.log(`${signal}: cerrando…`);
  stopping.abort();
  const force = setTimeout(() => process.exit(1), 5_000);
  force.unref();
  (server as HttpServer).close();
  await flushCounts();
  await closeDb().catch((e) => console.error("closeDb", e));
  process.exit(0);
}
for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void shutdown(signal));
process.on("message", (msg) => {
  if (msg === "shutdown") void shutdown("reinicio");
});
