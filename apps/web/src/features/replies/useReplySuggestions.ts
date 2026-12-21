import { useMemo, useState } from "react";
import { suggestReplies } from "@mortero/shared/replySuggestions";
import type { Dm } from "../../api";
import { repliesEnabled } from "./replyPreference";

const NONE: string[] = [];

/**
 * Respuestas para lo último que escribió la otra persona, o ninguna. Se calculan en el dispositivo.
 *
 * Es el único lugar que sabe de dónde salen: la pantalla solo recibe los textos. Para probar otra fuente (por ejemplo,
 * un modelo en el teléfono) se cambia acá, sin tocar la conversación. El mensaje que llega es contenido de otra
 * persona: no puede salir del dispositivo ni decidir nada por su cuenta.
 */
export function useReplySuggestions(messages: Dm[], myId: string | undefined, ready: boolean): string[] {
  // Se lee al abrir el chat: se cambia en Configuración, que es otra pantalla
  const [enabled] = useState(repliesEnabled);
  return useMemo(() => {
    if (!enabled || !ready || !myId) return NONE;
    return suggestReplies(messages.map((m) => ({
      mine: m.senderId === myId,
      text: m.kind === "text" && !m.photo && !m.expiring ? m.body : null,
      at: Date.parse(m.createdAt),
    })));
  }, [enabled, messages, myId, ready]);
}
