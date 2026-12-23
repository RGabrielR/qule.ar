import { useMemo, useState } from "react";
import { suggestReplies, type ChatLine } from "@mortero/shared/replySuggestions";
import type { Dm } from "../../api";
import { learnedReplies, rememberReply } from "./learnedReplies";
import { repliesEnabled } from "./replyPreference";

const NONE: string[] = [];

/**
 * Respuestas para lo último que escribió la otra persona, o ninguna. Se calculan en el dispositivo. `remember` anota lo
 * que la persona contesta, para sugerirle lo que repite.
 *
 * Es el único lugar que sabe de dónde salen: la pantalla solo recibe los textos. Para probar otra fuente (por ejemplo,
 * un modelo en el teléfono) se cambia acá, sin tocar la conversación. El mensaje que llega es contenido de otra
 * persona: no puede salir del dispositivo ni decidir nada por su cuenta.
 */
export function useReplySuggestions(messages: Dm[], myId: string | undefined, chatId: string, ready: boolean) {
  // Se lee al abrir el chat: se cambia en Configuración, que es otra pantalla
  const [enabled] = useState(repliesEnabled);
  const active = enabled && ready && Boolean(myId);
  const lines = useMemo((): ChatLine[] => !active ? [] : messages.map((m) => ({
    mine: m.senderId === myId,
    text: m.kind === "text" && !m.photo && !m.expiring ? m.body : null,
    at: Date.parse(m.createdAt),
  })), [active, messages, myId]);
  const replies = useMemo(() => active && myId ? suggestReplies(lines, Date.now(), learnedReplies(myId)) : NONE, [active, lines, myId]);
  /** Hay que llamarla antes de sumar el mensaje propio a la charla. */
  const remember = (reply: string) => {
    if (active && myId) rememberReply(myId, chatId, lines, reply);
  };
  return { replies, remember };
}
