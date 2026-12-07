import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ExternalLinkDialog } from "./ExternalLinkDialog";

// Sin "lookbehind" (?<=…): Safari lo soporta recién desde iOS 16.4, y en versiones anteriores una expresión así rompe
// la carga de toda la app. El carácter de antes del link se captura aparte (grupo 1) y se deja como texto.
const links = /(^|[\s([{<"'“‘¿¡])((?:https?:\/\/|www\.)[^\s<>"'“”‘’]+)/gi;

const closingPairs: Record<string, string> = { ")": "(", "]": "[", "}": "{" };

function trimTrailingPunctuation(value: string) {
  let url = value.replace(/[.,!?;:…]+$/u, "");
  for (;;) {
    const close = url.at(-1) ?? "";
    const open = closingPairs[close];
    if (!open || url.split(close).length <= url.split(open).length) return url;
    url = url.slice(0, -1).replace(/[.,!?;:…]+$/u, "");
  }
}

function toExternalUrl(value: string) {
  try {
    const url = new URL(/^www\./i.test(value) ? `https://${value}` : value);
    if ((url.protocol === "http:" || url.protocol === "https:") && !url.username && !url.password) {
      return url;
    }
  } catch {
    // Conservá el texto original si no forma una URL.
  }
  return null;
}

// Links a la propia app (un grupo compartido, un perfil): se abren adentro, sin el aviso de "Vas a salir"
const ACCOUNT_PAGES = /^\/(entrar|recuperar|nueva-clave)(\/|$)/i;
const APP_HOSTS = new Set(["qule.ar", "www.qule.ar"]);

function appPath(url: URL) {
  const ours = url.host === window.location.host || (url.protocol === "https:" && APP_HOSTS.has(url.hostname) && !url.port);
  // "//otro-sitio.com" es una dirección de afuera para el navegador y para el router, aunque cuelgue de qule.ar
  if (!ours || url.pathname.startsWith("//") || url.pathname.startsWith("/api/")) return null;
  // Las pantallas de la cuenta van con el aviso de siempre, para que nadie use un link a ellas para confundir
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { return null; }
  if (ACCOUNT_PAGES.test(path)) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

export function MessageText({ text }: { text: string | null }) {
  const [destination, setDestination] = useState<URL | null>(null);
  if (!text) return null;
  const parts: ReactNode[] = [];
  let cursor = 0;

  for (const match of text.matchAll(links)) {
    const start = match.index + match[1].length;
    const label = trimTrailingPunctuation(match[2]);
    const url = toExternalUrl(label);
    if (!url) continue;

    parts.push(text.slice(cursor, start));
    const inside = appPath(url);
    parts.push(inside ? (
      <Link key={start} className="message-link" to={inside}>{label}</Link>
    ) : (
      <button
        key={start}
        type="button"
        className="message-link"
        aria-haspopup="dialog"
        onClick={(event) => {
          event.currentTarget.focus({ preventScroll: true });
          setDestination(url);
        }}
      >
        {label}
      </button>
    ));
    cursor = start + label.length;
  }

  parts.push(text.slice(cursor));
  return (
    <>
      {parts}
      {destination && <ExternalLinkDialog destination={destination} onClose={() => setDestination(null)} />}
    </>
  );
}
