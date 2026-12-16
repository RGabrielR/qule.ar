import { DM_EVENTS, INBOX_LIMIT, type DmSettingsChange } from "@mortero/shared/realtime";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, getSocket, type ConversationSummary } from "../../api";

type Older = { items: ConversationSummary[]; more: boolean };
const NONE: Older = { items: [], more: true };

const byRecent = (a: ConversationSummary, b: ConversationSummary) =>
  b.lastMessageAt.localeCompare(a.lastMessageAt) || b.id.localeCompare(a.id);

/**
 * Los chats más viejos que la primera página de la bandeja. La bandeja en vivo trae los INBOX_LIMIT más recientes;
 * estos se piden de a una página cuando la persona toca "Cargar chats anteriores". Si un chat viejo recibe un mensaje,
 * pasa a la lista en vivo y deja de mostrarse acá. Con un bloqueo, se sacan los que ya no se pueden ver.
 */
export function useOlderChats(live: ConversationSummary[] | null) {
  const [older, setOlder] = useState<Older>(NONE);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const generation = useRef(0);

  useEffect(() => {
    if (live !== null) return;
    generation.current++;
    setOlder(NONE);
    setLoading(false);
    setError(false);
  }, [live]);

  // Un chat que eliminaste desaparece también de los anteriores (si te vuelven a escribir, vuelve a la lista en vivo)
  useEffect(() => {
    const socket = getSocket();
    const onSettings = ({ conversationId, change }: DmSettingsChange) => {
      if (change !== "cleared") return;
      setOlder((current) => current.items.some((c) => c.id === conversationId)
        ? { ...current, items: current.items.filter((c) => c.id !== conversationId) }
        : current);
    };
    socket.on(DM_EVENTS.settings, onSettings);
    return () => { socket.off(DM_EVENTS.settings, onSettings); };
  }, []);

  // Alguien bloqueó (vos o la otra persona): se vuelven a pedir por detrás los que ya estaban cargados, y se sacan los
  // que el servidor ya no manda. El resto queda igual, así la lista no salta
  const shown = useRef({ live, older: older.items });
  useEffect(() => { shown.current = { live, older: older.items }; });
  useEffect(() => {
    const socket = getSocket();
    const onAccess = async () => {
      const { live, older } = shown.current;
      const mine = generation.current;
      const end = [...older].sort(byRecent).at(-1);
      let cursor = live?.at(-1);
      if (!end || !cursor) return;
      const allowed = new Set<string>();
      try {
        for (;;) {
          const query = new URLSearchParams({ before: cursor.lastMessageAt, beforeId: cursor.id });
          const page: ConversationSummary[] = await api(`/conversations?${query}`, { cache: "no-store" });
          for (const c of page) allowed.add(c.id);
          const last = page.at(-1);
          if (!last || page.length < INBOX_LIMIT || byRecent(last, end) >= 0) break;
          cursor = last;
        }
      } catch {
        return;
      }
      if (mine !== generation.current) return;
      const gone = new Set(older.filter((c) => !allowed.has(c.id)).map((c) => c.id));
      setOlder((current) => ({ ...current, items: current.items.filter((c) => !gone.has(c.id)) }));
    };
    socket.on(DM_EVENTS.access, onAccess);
    // Sin conexión se pudo perder el aviso de un bloqueo
    socket.io.on("reconnect", onAccess);
    return () => {
      socket.off(DM_EVENTS.access, onAccess);
      socket.io.off("reconnect", onAccess);
    };
  }, []);

  const chats = useMemo(() => {
    if (!live) return live;
    if (!older.items.length) return live;
    const shown = new Set(live.map((c) => c.id));
    return [...live, ...older.items.filter((c) => !shown.has(c.id))].sort(byRecent);
  }, [live, older.items]);

  // Hay más si la primera página vino completa y la última que pedimos también.
  const hasMore = !!live && live.length >= INBOX_LIMIT && older.more;

  const loadMore = useCallback(async () => {
    const last = chats?.at(-1);
    if (!last || loading) return;
    const mine = generation.current;
    setLoading(true);
    setError(false);
    try {
      const query = new URLSearchParams({ before: last.lastMessageAt, beforeId: last.id });
      const page = await api<ConversationSummary[]>(`/conversations?${query}`, { cache: "no-store" });
      if (mine !== generation.current) return;
      setOlder((current) => {
        const known = new Set(current.items.map((c) => c.id));
        return { items: [...current.items, ...page.filter((c) => !known.has(c.id))], more: page.length >= INBOX_LIMIT };
      });
    } catch {
      if (mine === generation.current) setError(true);
    } finally {
      if (mine === generation.current) setLoading(false);
    }
  }, [chats, loading]);

  return { chats, hasMore, loading, error, loadMore };
}
