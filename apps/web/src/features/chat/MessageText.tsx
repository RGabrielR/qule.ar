import { useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ExternalLinkDialog } from "./ExternalLinkDialog";
import { GroupShareCard } from "../groups/GroupShareCard";
import { groupIdFromPath } from "../groups/groupLink";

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

/** El grupo de un link a la propia app (`/grupos/<id>`), venga del dominio que venga. */
function groupIdIn(url: URL) {
  const inside = appPath(url);
  return inside ? groupIdFromPath(new URL(inside, window.location.origin).pathname) : null;
}

/** Si el texto trae el link de un grupo, la burbuja se ensancha para que entre la tarjeta. */
export function hasGroupLink(text: string | null) {
  if (!text) return false;
  for (const match of text.matchAll(links)) {
    const url = toExternalUrl(trimTrailingPunctuation(match[2]));
    if (url && groupIdIn(url)) return true;
  }
  return false;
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
    const groupId = groupIdIn(url);
    const inside = appPath(url);
    if (groupId) {
      // El link a un grupo no se ve: se transforma en una tarjeta con la vista previa.
      parts.push(<GroupShareCard key={start} groupId={groupId} />);
    } else if (inside) {
      parts.push(<Link key={start} className="message-link" to={inside}>{label}</Link>);
    } else {
      parts.push(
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
        </button>,
      );
    }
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
