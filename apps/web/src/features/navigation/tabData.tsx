import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useLocation } from "react-router";
import { api, ApiError, getSocket, type ConversationSummary, type MyGroup, type MyInvite } from "../../api";
import { useLiveInbox } from "../messages/useLiveInbox";
import { motionMs } from "../../motion";
import { useLiveGroups } from "../groups/useLiveGroups";
import { createStartData, type StartData, type StartPath } from "./startData";

const FRESH_MS = 15_000;
export const GROUP_EVENTS = ["group:request", "group:accepted", "group:rejected", "group:removed", "group:gone", "group:role", "group:invite"] as const;
const NO_CONVERSATIONS: ConversationSummary[] = [];
/** Gente, también cuando se entra por la dirección principal, que lleva ahí. */
const isPeople = (pathname: string) => pathname === "/" || pathname.startsWith("/cerca");
type Refresh = "recent" | "refresh" | "clear";

function useTabResource<T>(start: StartData, path: StartPath, onUnauthorized: () => void, fallback?: T) {
  const [data, setData] = useState<T | null>(null);
  const currentData = useRef<T | null>(null);
  const updatedAt = useRef<number | null>(null);
  const inFlight = useRef<{ controller: AbortController; again: boolean; settled: Promise<void> } | null>(null);
  const update = useCallback((value: T | null) => {
    currentData.current = value;
    setData(value);
  }, []);
  const invalidatePendingLoad = useCallback(() => {
    if (!inFlight.current) return false;
    inFlight.current.again = true;
    return true;
  }, []);

  // La promesa se cumple cuando termina el pedido, incluido el que se repite si algo cambió mientras tanto.
  const load = useCallback((mode: Refresh = "recent"): Promise<void> => {
    if (mode === "clear") {
      inFlight.current?.controller.abort();
      inFlight.current = null;
      updatedAt.current = null;
      update(null);
    }
    if (mode === "recent") {
      // Si la lista tiene más de 15 segundos, se sigue mostrando mientras llega la nueva: así cambiar de pestaña
      // nunca deja la pantalla vacía esperando al servidor. Los eventos en vivo ya la mantienen al día.
      if (updatedAt.current !== null && Date.now() - updatedAt.current < FRESH_MS) return Promise.resolve();
    }
    if (inFlight.current) {
      if (mode === "refresh") inFlight.current.again = true;
      return inFlight.current.settled;
    }

    let finish = () => {};
    const settled = new Promise<void>((resolve) => { finish = resolve; });

    function fetchData() {
      const request = { controller: new AbortController(), again: false, settled };
      inFlight.current = request;
      const { signal } = request.controller;
      start.first<T>(path, signal).then((value) => {
        if (signal.aborted || request.again) return;
        updatedAt.current = Date.now();
        update(value);
      }).catch((error: unknown) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && [401, 403].includes(error.status)) {
          updatedAt.current = null;
          update(null);
          onUnauthorized();
        } else if (fallback !== undefined && currentData.current === null) {
          update(fallback);
        }
      }).finally(() => {
        if (inFlight.current !== request) return finish();
        inFlight.current = null;
        if (request.again) fetchData();
        else finish();
      });
    }
    fetchData();
    return settled;
  }, [start, path, onUnauthorized, fallback, update]);

  useLayoutEffect(() => () => {
    inFlight.current?.controller.abort();
    inFlight.current = null;
  }, []);

  return [data, load, { currentData, invalidatePendingLoad, update }] as const;
}

type TabData = {
  start: StartData;
  groups: MyGroup[] | null;
  /** Las menciones que tenía sin ver cada grupo al abrirlo (ver useLiveGroups). */
  openedMentions: RefObject<Map<string, string[]>>;
  invites: MyInvite[] | null;
  conversations: ConversationSummary[] | null;
  /** Filas de la bandeja que se están yendo: se muestran saliendo (ver hideConversations). */
  leavingConversations: ReadonlySet<ConversationSummary>;
  refreshGroups: (mode?: Refresh) => Promise<void>;
  refreshConversations: (mode?: Refresh) => Promise<void>;
  /** Cambia la estrellita del chat con esa persona en la bandeja ya cargada, sin pedirla de nuevo. */
  setConversationFavorite: (userId: string, favorite: boolean) => void;
  /** Silenciar o activar un grupo en la lista ya cargada, así el número de la barra se entera en el momento. */
  markGroupMuted: (groupId: string, muted: boolean) => void;
  refreshAfterBlock: () => void;
  /**
   * Saca de la bandeja ya cargada los chats que cumplen `match` (bloquear, vaciar), sin pedirla de nuevo: primero se
   * marcan para que salgan con una animación y después se quitan. Devuelve cómo deshacerlo si el pedido falla.
   */
  hideConversations: (match: (chat: ConversationSummary) => boolean) => () => void;
};

const TabDataContext = createContext<TabData | null>(null);

export function useTabData() {
  const data = useContext(TabDataContext);
  if (!data) throw new Error("Faltan los datos de las pestañas");
  return data;
}

export function TabDataProvider({ children, onUnauthorized, userId }: { children: ReactNode; onUnauthorized: () => void; userId: string }) {
  const { pathname } = useLocation();
  // Gente no necesita estas listas para dibujarse: ahí se piden un momento después
  const [start] = useState(() => createStartData(isPeople(pathname)));
  const [groups, loadGroups, groupsResource] = useTabResource<MyGroup[]>(start, "/groups", onUnauthorized);
  const openedMentions = useLiveGroups(userId, pathname, groups, groupsResource);
  const [invites, loadInvites] = useTabResource<MyInvite[]>(start, "/invites", onUnauthorized);
  const [conversations, loadConversations, inbox] = useTabResource(start, "/conversations", onUnauthorized, NO_CONVERSATIONS);
  useLiveInbox(userId, inbox, loadConversations, onUnauthorized);
  // Filas de la bandeja que se están yendo (ver hideConversations)
  const leaving = useRef(new Set<ConversationSummary>());
  const refreshGroups = useCallback(
    (mode?: Refresh) => Promise.all([loadGroups(mode), loadInvites(mode)]).then(() => {}),
    [loadGroups, loadInvites],
  );

  useLayoutEffect(() => {
    if (!isPeople(pathname)) start.hurry();
    if (pathname === "/grupos") refreshGroups();
    if (pathname === "/mensajes") loadConversations();
  }, [start, pathname, refreshGroups, loadConversations]);

  // Este efecto corre después del de la pantalla. "/" es solo un paso: Gente se dibuja recién en /cerca
  useEffect(() => {
    if (pathname !== "/") start.shown();
  }, [start, pathname]);

  useEffect(() => {
    refreshGroups();
    loadConversations();
    const socket = getSocket();
    const groupsChanged = () => refreshGroups("refresh");
    const groupAccessLost = () => refreshGroups("clear");
    const onReconnect = () => refreshGroups("clear");

    for (const event of GROUP_EVENTS) {
      socket.on(event, event === "group:removed" || event === "group:gone" ? groupAccessLost : groupsChanged);
    }
    socket.io.on("reconnect", onReconnect);
    // Al abrir la app, las listas suelen llegar antes que la conexión en vivo: lo que pasó en el medio (una mención, un
    // mensaje) no lo avisó nadie. Se piden de nuevo una sola vez, y solo las que ya habían llegado.
    const onFirstConnect = () => {
      if (groupsResource.currentData.current) void loadGroups("refresh");
      if (inbox.currentData.current) void loadConversations("refresh");
    };
    if (!socket.connected) socket.once("connect", onFirstConnect);
    return () => {
      for (const event of GROUP_EVENTS) {
        socket.off(event, event === "group:removed" || event === "group:gone" ? groupAccessLost : groupsChanged);
      }
      socket.io.off("reconnect", onReconnect);
      socket.off("connect", onFirstConnect);
    };
  }, [groupsResource.currentData, inbox.currentData, loadConversations, loadGroups, refreshGroups]);

  function setConversationFavorite(userId: string, favorite: boolean) {
    // Si justo estaba llegando la bandeja, puede traer la estrellita de antes: que se vuelva a pedir al terminar
    inbox.invalidatePendingLoad();
    const list = inbox.currentData.current;
    if (!list?.some((chat) => chat.other?.id === userId && Boolean(chat.favorite) !== favorite)) return;
    inbox.update(list.map((chat) => (chat.other?.id === userId ? { ...chat, favorite } : chat)));
  }

  function markGroupMuted(groupId: string, muted: boolean) {
    // Si justo estaba llegando la lista, puede traer el valor de antes: que se vuelva a pedir al terminar
    groupsResource.invalidatePendingLoad();
    const list = groupsResource.currentData.current;
    if (!list?.some((g) => g.id === groupId && g.muted !== muted)) return;
    groupsResource.update(list.map((g) => (g.id === groupId ? { ...g, muted } : g)));
  }

  function refreshAfterBlock() {
    loadInvites("clear");
    // Por detrás: la bandeja no se vacía (ni vuelve arriba) mientras llega la nueva
    loadConversations("refresh");
  }

  function hideConversations(match: (chat: ConversationSummary) => boolean) {
    // Si justo estaba llegando la bandeja, puede traer los chats que se acaban de sacar: que se vuelva a pedir
    inbox.invalidatePendingLoad();
    const before = inbox.currentData.current ?? [];
    // Se marcan las filas en sí (no los ids): si llega un mensaje nuevo de ese chat mientras sale, la fila nueva no
    // se toca
    const outgoing = new Map(before.filter(match).map((chat) => [chat.id, { ...chat }]));
    if (!outgoing.size) return () => {};
    for (const row of outgoing.values()) leaving.current.add(row);
    inbox.update(before.map((chat) => outgoing.get(chat.id) ?? chat));
    const drop = () => {
      for (const row of outgoing.values()) leaving.current.delete(row);
      const list = inbox.currentData.current;
      if (list) inbox.update(list.filter((chat) => !leaving.current.has(chat) && ![...outgoing.values()].includes(chat)));
    };
    const timer = window.setTimeout(drop, motionMs("--dur-base"));
    return () => {
      window.clearTimeout(timer);
      for (const row of outgoing.values()) leaving.current.delete(row);
      // Vuelven a su lugar (la bandeja va del chat más reciente al más viejo), salvo que ya haya vuelto con un mensaje
      const list = (inbox.currentData.current ?? []).filter((chat) => ![...outgoing.values()].includes(chat));
      const back = before.filter((chat) => outgoing.has(chat.id) && !list.some((c) => c.id === chat.id));
      inbox.update([...list, ...back].sort((a, b) => b.lastMessageAt.localeCompare(a.lastMessageAt)));
    };
  }


  return (
    <TabDataContext.Provider value={{ start, groups, openedMentions, invites, conversations, leavingConversations: leaving.current, refreshGroups, refreshConversations: loadConversations, setConversationFavorite, markGroupMuted, refreshAfterBlock, hideConversations }}>
      {children}
    </TabDataContext.Provider>
  );
}
