// Service worker de qule.ar: hace la app instalable y recibe notificaciones push.
/**
 * La app guardada en el dispositivo: la página de inicio y los archivos con los que arranca. Al abrirla aparece sin
 * esperar al servidor, y se renueva por detrás para la próxima vez. Nunca guarda nada del API: ni datos ni fotos.
 * Para apagarlo sin publicar otra versión, ver "App guardada en el dispositivo" en docs/DEPLOY.md.
 */
const APP_CACHE = "app-1";
/** Con mala señal, una actualización pedida no deja la pantalla vacía: pasado esto se abre lo guardado. */
const UPDATE_TIMEOUT_MS = 8_000;
const startupFiles = (html) => [...new Set(html.match(/\/assets\/[\w./-]+/g) ?? [])];
const isPage = (res) => (res.headers.get("content-type") ?? "").includes("text/html");

let refreshing;
/** Baja la página y, si cambió, sus archivos. Recién con todo guardado reemplaza a la anterior. */
const refreshApp = () => (refreshing ??= downloadApp().catch(() => {}).finally(() => { refreshing = undefined; }));
async function downloadApp() {
  const res = await fetch("/", { cache: "no-store" });
  if (!res.ok || res.redirected || !isPage(res)) return;
  if (res.headers.get("x-saved-app") === "off") return void (await caches.delete(APP_CACHE));
  const html = await res.clone().text();
  const files = startupFiles(html);
  if (!files.length) return; // en desarrollo no hay archivos con versión: no se guarda nada
  const cache = await caches.open(APP_CACHE);
  await Promise.all(files.map(async (file) => {
    if (await cache.match(file, { ignoreVary: true })) return;
    const asset = await fetch(file);
    // Un archivo que ya no existe devuelve la página de inicio: si salió otra versión justo ahora, se deja la anterior
    if (!asset.ok || isPage(asset)) throw new Error("Falta un archivo");
    await cache.put(file, asset);
  }));
  await cache.put("/", res);
  const keep = new Set(["/", ...files]);
  await Promise.all((await cache.keys()).filter((req) => !keep.has(new URL(req.url).pathname)).map((req) => cache.delete(req)));
}

/** La página guardada, solo si también están todos sus archivos. */
async function savedApp() {
  const page = await caches.match("/", { cacheName: APP_CACHE, ignoreVary: true });
  if (!page) return;
  const files = await Promise.all(startupFiles(await page.clone().text())
    .map((file) => caches.match(file, { cacheName: APP_CACHE, ignoreVary: true })));
  return files.every(Boolean) ? page : undefined;
}

async function openApp(event, updating) {
  const saved = await savedApp().catch(() => undefined);
  const fresh = () => fetch(event.request);
  if (!saved) return fresh();
  if (!updating) return saved;
  const late = new Promise((resolve) => setTimeout(() => resolve(saved), UPDATE_TIMEOUT_MS));
  return Promise.race([fresh().catch(() => saved), late]);
}

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(refreshApp());
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/assets/")) {
    event.respondWith(caches.match(request, { cacheName: APP_CACHE, ignoreVary: true })
      .catch(() => undefined).then((saved) => saved ?? fetch(request)));
    return;
  }
  // Las pantallas de la app comparten la misma página. El API (entrar con Google, por ejemplo) y los archivos van directo.
  if (request.mode !== "navigate" || /^\/(api|socket\.io)(\/|$)/.test(url.pathname) || /\.\w+$/.test(url.pathname)) return;
  event.respondWith(openApp(event, url.searchParams.has("actualizar")));
  event.waitUntil(refreshApp());
});

self.addEventListener("push", (event) => {
  let data = { title: "qule.ar", body: "Tenés novedades", url: "/" };
  try {
    data = { ...data, ...event.data.json() };
  } catch {
    /* payload vacío o inválido: usamos el texto genérico */
  }
  event.waitUntil(
    (async () => {
      // Solo se omite si la persona está mirando justo esa pantalla, en la ventana que tiene el foco.
      // Antes alcanzaba con que la app estuviera "visible": en la compu una pestaña abierta atrás de otra
      // ventana cuenta como visible, así que los avisos no aparecían nunca.
      const path = new URL(data.url || "/", self.location.origin).pathname;
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const looking = wins.some((w) => w.focused && w.visibilityState === "visible" && new URL(w.url).pathname === path);
      if (looking && !data.always) return;
      await self.registration.showNotification(data.title, {
        body: data.body,
        // Los avisos de moderación traen su propio ícono (ver push.ts); el resto, el de la app
        icon: data.icon || "/icon-192.png",
        // Silueta blanca con fondo transparente: con un PNG a color, Android muestra un cuadrado blanco
        badge: data.badge || "/badge-96.png",
        tag: data.tag,
        renotify: Boolean(data.tag),
        data: { url: data.url },
      });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const destination = new URL(event.notification.data?.url || "/", self.location.origin);
  const target = destination.origin === self.location.origin ? destination : new URL("/", self.location.origin);
  if (event.notification.tag.startsWith("req-") && /^\/grupos\/[^/]+\/info$/.test(target.pathname)) {
    target.pathname = target.pathname.replace(/\/info$/, "/solicitudes");
  }
  if (/^\/grupos\/[^/]+\/solicitudes$/.test(target.pathname) || target.pathname === "/toques" || /^\/mensajes\/[^/]+$/.test(target.pathname)) {
    target.searchParams.set("aviso", "1");
  }
  const url = target.href;
  event.waitUntil(
    (async () => {
      const wins = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of wins) {
        if (new URL(w.url).origin === self.location.origin) {
          await w.focus();
          return w.navigate(url);
        }
      }
      return self.clients.openWindow(url);
    })(),
  );
});
