import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { api, getSocket, type GroupMessage, type MyGroup } from "../../api";

/** Cada cuánto, como mucho, se avisa al servidor que un grupo abierto se leyó. */
const READ_EVERY_MS = 5_000;

/** Como los chats: el general fijo arriba y después el del mensaje más nuevo. */
export function sortGroups(list: MyGroup[]) {
  return [...list].sort((a, b) =>
    Number(b.isGeneral) - Number(a.isGeneral)
    || (b.lastMessageAt ?? "").localeCompare(a.lastMessageAt ?? "")
    || a.name.localeCompare(b.name, "es"));
}

/**
 * Grupos con mensajes sin leer, para el número de la barra de abajo. El general y los silenciados no cuentan,
 * salvo que me hayan mencionado.
 */
export function unreadGroups(list: MyGroup[] | null) {
  return list?.filter((g) => g.mentions.length > 0 || (g.unread && !g.isGeneral && !g.muted)).length ?? 0;
}

function openGroupId(pathname: string) {
  return /^\/grupos\/([^/]+)\/?$/.exec(pathname)?.[1] ?? null;
}

function useVisible() {
  const [visible, setVisible] = useState(() => document.visibilityState === "visible");
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}

/**
 * Mantiene "Mis grupos" al día con los mensajes que ya llegan en vivo, sin volver a pedir la lista: el grupo
 * sube arriba y, si no es mío ni lo tengo abierto, queda sin leer. El grupo abierto se marca leído acá y en el
 * servidor (como mucho cada pocos segundos por grupo, para no escribir en la base con cada mensaje).
 */
export function useLiveGroups(
  userId: string,
  pathname: string,
  groups: MyGroup[] | null,
  { currentData, invalidatePendingLoad, update }: {
    currentData: RefObject<MyGroup[] | null>;
    invalidatePendingLoad: () => boolean;
    update: (data: MyGroup[] | null) => void;
  },
) {
  // Las menciones sin ver del grupo que se abrió: se marcan leídas al entrar, y el chat puede estar bajando todavía
  const openedMentions = useRef(new Map<string, string[]>());
  const openId = openGroupId(pathname);
  const visible = useVisible();
  const sent = useRef(new Map<string, { at: number; timer?: ReturnType<typeof setTimeout> }>());

  useEffect(() => {
    const socket = getSocket();
    const onMessage = (m: GroupMessage) => {
      const list = currentData.current;
      const g = list?.find((x) => x.id === m.groupId);
      if (!list || !g || g.isGeneral) return;
      const lastMessageAt = g.lastMessageAt && g.lastMessageAt > m.scheduledAt ? g.lastMessageAt : m.scheduledAt;
      const unread = g.unread || m.author.id !== userId;
      if (lastMessageAt === g.lastMessageAt && unread === g.unread) return;
      update(sortGroups(list.map((x) => (x.id === g.id ? { ...x, lastMessageAt, unread } : x))));
    };
    const onMention = ({ groupId, messageId }: { groupId: string; messageId: string }) => {
      // Si la lista se está pidiendo, la respuesta puede ser de antes de la mención: se pide de nuevo
      invalidatePendingLoad();
      const list = currentData.current;
      const g = list?.find((x) => x.id === groupId);
      if (!list || !g || g.mentions.includes(messageId)) return;
      update(list.map((x) => (x.id === groupId ? { ...x, mentions: [...x.mentions, messageId] } : x)));
    };
    // Un grupo cerrado se abrió: es una novedad para todo el grupo, salvo para quien lo cambió (solo puede el dueño)
    const onOpen = ({ groupId, openToAll, openedAt }: { groupId: string; openToAll: boolean; openedAt: string | null }) => {
      invalidatePendingLoad();
      const list = currentData.current;
      const g = list?.find((x) => x.id === groupId);
      if (!list || !g) return;
      const news = openedAt && openedAt > (g.lastMessageAt ?? "") ? { lastMessageAt: openedAt, unread: g.unread || g.role !== "owner" } : {};
      update(sortGroups(list.map((x) => (x.id === groupId ? { ...x, openToAll, openedAt, ...news } : x))));
    };
    socket.on("group:message", onMessage);
    socket.on("group:open", onOpen);
    socket.on("group:mention", onMention);
    return () => {
      socket.off("group:message", onMessage);
      socket.off("group:open", onOpen);
      socket.off("group:mention", onMention);
    };
  }, [currentData, invalidatePendingLoad, update, userId]);

  // El grupo que tengo abierto y a la vista no queda sin leer
  const openUnread = !!openId && visible && !!groups?.some((g) => g.id === openId && (g.unread || g.mentions.length > 0));
  useLayoutEffect(() => {
    if (!openUnread || !openId) return;
    const list = currentData.current;
    const unseen = list?.find((g) => g.id === openId)?.mentions ?? [];
    if (unseen.length) openedMentions.current.set(openId, [...new Set([...(openedMentions.current.get(openId) ?? []), ...unseen])]);
    if (list) update(list.map((g) => (g.id === openId ? { ...g, unread: false, mentions: [] } : g)));
    const state = sent.current.get(openId) ?? { at: 0 };
    sent.current.set(openId, state);
    if (state.timer) return;
    const send = () => {
      state.timer = undefined;
      state.at = Date.now();
      api(`/groups/${openId}/read`, { method: "PUT" }).catch(() => {});
    };
    const wait = state.at + READ_EVERY_MS - Date.now();
    if (wait <= 0) send();
    else state.timer = setTimeout(send, wait);
  }, [openUnread, openId, currentData, update]);

  useEffect(() => () => {
    for (const state of sent.current.values()) clearTimeout(state.timer);
  }, []);

  return openedMentions;
}
