import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "./env.js";

/**
 * Links peligrosos (phishing, estafas, virus) en los chats.
 *
 * El servidor baja listas públicas un par de veces por día y compara contra ellas cuando alguien toca un link.
 * Ningún link sale del servidor: no se le pregunta a Google ni a nadie, y no se guarda quién tocó qué.
 *
 * - Lo baja solo el proceso líder y lo deja en DATA_DIR/link-lists. Los demás procesos leen esos archivos.
 * - Si una lista no se puede bajar, queda la última que se bajó bien.
 * - Que un link no figure no prueba que sea seguro: las listas siempre llegan un poco tarde.
 */
type ListKind = "domains" | "urls";
type ListSource = { name: string; url: string; kind: ListKind };

export const LINK_LISTS: ListSource[] = [
  // Dominios de phishing de varias fuentes (PhishTank, OpenPhish, CERT.PL, urlscan.io y otras). CC BY-NC 4.0.
  { name: "phishing-army", url: "https://phishing.army/download/phishing_army_blocklist.txt", kind: "domains" },
  // Links puntuales de phishing, sobre todo en sitios compartidos (Google Sites, Firebase…) donde no se puede
  // marcar el dominio entero. Feed comunitario, uso no comercial.
  { name: "openphish", url: "https://openphish.com/feed.txt", kind: "urls" },
];

const REFRESH_MS = 6 * 3_600_000;
const RELOAD_MS = 10 * 60_000;
const MAX_LIST_BYTES = 20 * 1024 * 1024;
const domainLine = /^(?=.{1,253}$)(?:[a-z\d](?:[a-z\d-]{0,61}[a-z\d])?\.)+[a-z\d-]{2,63}$/;

/**
 * Sitios enormes que la gente usa todos los días. Si por error una lista marca uno de estos (o un subdominio, como
 * docs.google.com), no se bloquea el sitio entero: ahí solo cuentan los links exactos de la lista de URLs.
 */
const NEVER_WHOLE_DOMAIN = new Set([
  "google.com", "google.com.ar", "youtube.com", "gmail.com", "microsoft.com", "live.com", "office.com", "apple.com",
  "icloud.com", "facebook.com", "instagram.com", "whatsapp.com", "wa.me", "x.com", "twitter.com", "tiktok.com",
  "linkedin.com", "github.com", "dropbox.com", "mercadolibre.com.ar", "mercadopago.com.ar", "gob.ar", "qule.ar",
]);

function underNeverWhole(host: string) {
  const labels = host.split(".");
  return labels.some((_, i) => NEVER_WHOLE_DOMAIN.has(labels.slice(i).join(".")));
}

const listDir = () => path.join(env.DATA_DIR, "link-lists");
const listPath = (name: string) => path.join(listDir(), `${name}.txt`);

/** Nombre de dominio en minúsculas, sin el punto final. */
function normalHost(host: string) {
  return host.toLowerCase().replace(/\.$/, "");
}

/** El link como se compara: sin el #, sin la barra final y con el dominio en minúsculas. */
export function urlKey(raw: string) {
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    url.hash = "";
    return `${normalHost(url.hostname)}${url.port ? `:${url.port}` : ""}${url.pathname}${url.search}`.replace(/\/$/, "");
  } catch {
    return null;
  }
}

/** Una línea por dominio; se ignoran comentarios y todo lo que no sea un dominio. */
export function parseList(kind: ListKind, text: string) {
  const out: string[] = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    if (kind === "domains") {
      const host = normalHost(line);
      if (domainLine.test(host) && !underNeverWhole(host)) out.push(host);
    } else {
      const key = urlKey(line);
      if (key) out.push(key);
    }
  }
  return out;
}

export class LinkLists {
  domains = new Set<string>();
  urls = new Set<string>();

  add(kind: ListKind, entries: Iterable<string>) {
    const target = kind === "domains" ? this.domains : this.urls;
    for (const entry of entries) target.add(entry);
  }

  /** Si el link figura: su dominio (o uno de los de arriba, "a.estafa.com" → "estafa.com") o el link exacto. */
  isDangerous(raw: string) {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      return false;
    }
    const labels = normalHost(url.hostname).split(".");
    for (let i = 0; i <= labels.length - 2; i++) {
      if (this.domains.has(labels.slice(i).join("."))) return true;
    }
    const key = urlKey(raw);
    return key !== null && this.urls.has(key);
  }
}

let current = new LinkLists();
let loadedStamp = "";

async function stamp() {
  const parts = await Promise.all(LINK_LISTS.map((l) => stat(listPath(l.name)).then((s) => `${s.mtimeMs}:${s.size}`, () => "-")));
  return parts.join("|");
}

/** Vuelve a leer las listas del disco si cambiaron desde la última vez. */
export async function reloadLinkLists() {
  const now = await stamp();
  if (now === loadedStamp) return;
  const next = new LinkLists();
  for (const list of LINK_LISTS) {
    const text = await readFile(listPath(list.name), "utf8").catch(() => "");
    next.add(list.kind, text.split("\n").filter(Boolean));
  }
  current = next;
  loadedStamp = now;
}

/** Baja cada lista y la guarda normalizada. Si una falla, se conserva la anterior. */
export async function downloadLinkLists(fetcher: typeof fetch = fetch) {
  await mkdir(listDir(), { recursive: true });
  for (const list of LINK_LISTS) {
    try {
      const res = await fetcher(list.url, { signal: AbortSignal.timeout(60_000), headers: { "User-Agent": "qule.ar link-check" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const length = Number(res.headers.get("content-length") ?? 0);
      if (length > MAX_LIST_BYTES) throw new Error("lista demasiado grande");
      const text = await res.text();
      if (text.length > MAX_LIST_BYTES) throw new Error("lista demasiado grande");
      const entries = parseList(list.kind, text);
      if (!entries.length) throw new Error("lista vacía");
      const tmp = `${listPath(list.name)}.tmp`;
      await writeFile(tmp, entries.join("\n"));
      await rename(tmp, listPath(list.name));
    } catch (e) {
      console.error(`Listas de links: no se pudo bajar ${list.name}:`, e instanceof Error ? e.message : e);
    }
  }
}

export function isDangerousLink(raw: string) {
  return current.isDangerous(raw);
}

/** Arranca el chequeo de links. El líder baja las listas; todos los procesos las leen del disco. */
export function startLinkLists(leader: boolean) {
  if (!env.LINK_LISTS) return;
  const reload = () => reloadLinkLists().catch((e) => console.error("Listas de links", e));
  if (leader) {
    const refresh = () => downloadLinkLists().then(reload);
    void refresh();
    setInterval(refresh, REFRESH_MS).unref();
  }
  void reload();
  setInterval(reload, RELOAD_MS).unref();
}
