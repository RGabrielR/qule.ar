import { useState, type ReactNode } from "react";
import { ExternalLinkDialog } from "./ExternalLinkDialog";
import { GroupShareCard } from "../groups/GroupShareCard";
import { groupIdFromUrl } from "../groups/groupLink";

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

/** Si el texto trae el link de un grupo, la burbuja se ensancha para que entre la tarjeta. */
export function hasGroupLink(text: string | null) {
  if (!text) return false;
  for (const match of text.matchAll(links)) {
    const url = toExternalUrl(trimTrailingPunctuation(match[2]));
    if (url && groupIdFromUrl(url)) return true;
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
    const groupId = groupIdFromUrl(url);
    if (groupId) {
      // El link a un grupo no se ve: se transforma en una tarjeta con la vista previa.
      parts.push(<GroupShareCard key={start} groupId={groupId} />);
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
