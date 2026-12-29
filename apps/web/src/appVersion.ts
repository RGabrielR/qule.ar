/** Sello de este build, lo pone vite.config.ts. */
declare const __APP_VERSION__: string;
export const THIS_VERSION = __APP_VERSION__;

const KEY = "mortero:version-nueva";
/** Va en la dirección al actualizar, para que el navegador no pueda abrir una copia guardada. Se saca al arrancar. */
const PARAM = "actualizar";
/** Cuánto se espera antes de volver a insistir con la misma versión. */
const QUIET_MS = 24 * 3_600_000;
/** Con mala señal, el botón no se queda esperando: se recarga igual. */
const REFRESH_TIMEOUT_MS = 4_000;

type Notice = { version: string; at: number; tried: boolean };

// En memoria también: si el navegador no deja guardar, al menos no se repite en esta apertura
let last: Notice | null = null;

function read(): Notice | null {
  try {
    return (JSON.parse(localStorage.getItem(KEY) ?? "null") as Notice | null) ?? last;
  } catch {
    return last;
  }
}

function save(version: string, tried: boolean) {
  last = { version, at: Date.now(), tried };
  try { localStorage.setItem(KEY, JSON.stringify(last)); } catch { /* queda en memoria */ }
}

const recent = (version: string) => {
  const n = read();
  return n && n.version === version && Date.now() - n.at < QUIET_MS ? n : null;
};

export async function latestVersion(): Promise<string | null> {
  try {
    const res = await fetch("/version.json", { cache: "no-store" });
    if (!res.ok) return null;
    const data = (await res.json()) as { version?: string };
    return data.version ?? null;
  } catch {
    return null; // sin conexión: se vuelve a intentar más tarde
  }
}

/** "Después": no volver a avisar de esta versión por un día, aunque se cierre la app. */
export const postpone = (version: string) => save(version, recent(version)?.tried ?? false);
export const shouldOffer = (version: string) => !recent(version);

/**
 * Pasa a la versión nueva, en la misma pantalla. Un `reload()` a secas no siempre alcanza: hay celulares que
 * vuelven a abrir la página que tenían guardada, y el cartel aparecía una y otra vez.
 * Devuelve false si ya se probó con esta versión y no sirvió, para no recargar sin parar.
 */
export async function updateTo(version: string): Promise<boolean> {
  if (recent(version)?.tried) return false;
  save(version, true);
  // Renueva lo que haya guardado de la página de inicio y de esta, para la próxima vez que se abra la app
  await Promise.all(["/", window.location.pathname].map((url) =>
    fetch(url, { cache: "reload", signal: AbortSignal.timeout(REFRESH_TIMEOUT_MS) }).catch(() => {})));
  const url = new URL(window.location.href);
  url.searchParams.set(PARAM, version);
  window.location.replace(url);
  return true;
}

/** Al arrancar, antes de dibujar: saca de la dirección lo que agregó `updateTo`. */
export function cleanUpdateUrl() {
  const url = new URL(window.location.href);
  const version = url.searchParams.get(PARAM);
  if (version === null) return;
  // Si no se pudo guardar que ya se probó, la dirección lo dice
  last ??= { version, at: Date.now(), tried: true };
  url.searchParams.delete(PARAM);
  window.history.replaceState(window.history.state, "", url);
}
