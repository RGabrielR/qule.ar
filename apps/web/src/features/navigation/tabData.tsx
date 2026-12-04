import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router";
import { api, ApiError, getSocket, type ConversationSummary, type MyGroup, type MyInvite } from "../../api";
import { useLiveInbox } from "../messages/useLiveInbox";
import { useLiveGroups } from "../groups/useLiveGroups";

const FRESH_MS = 15_000;
export const GROUP_EVENTS = ["group:request", "group:accepted", "group:rejected", "group:removed", "group:gone", "group:role", "group:invite"] as const;
const NO_CONVERSATIONS: ConversationSummary[] = [];
type Refresh = "recent" | "refresh" | "clear";

function useTabResource<T>(path: string, onUnauthorized: () => void, fallback?: T) {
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
      api<T>(path, { signal, cache: "no-store" }).then((value) => {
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
  }, [path, onUnauthorized, fallback, update]);

  useLayoutEffect(() => () => {
    inFlight.current?.controller.abort();
    inFlight.current = null;
  }, []);

  return [data, load, { currentData, invalidatePendingLoad, update }] as const;
}

type TabData = {
  groups: MyGroup[] | null;
  invites: MyInvite[] | null;
  conversations: ConversationSummary[] | null;
  refreshGroups: (mode?: Refresh) => Promise<void>;
  refreshConversations: (mode?: Refresh) => Promise<void>;
  /** Cambia la estrellita del chat con esa persona en la bandeja ya cargada, sin pedirla de nuevo. */
  setConversationFavorite: (userId: string, favorite: boolean) => void;
  /** Silenciar o activar un grupo en la lista ya cargada, así el número de la barra se entera en el momento. */
  markGroupMuted: (groupId: string, muted: boolean) => void;
  refreshAfterBlock: () => void;
};

const TabDataContext = createContext<TabData | null>(null);

export function useTabData() {
  const data = useContext(TabDataContext);
  if (!data) throw new Error("Faltan los datos de las pestañas");
  return data;
}

export function TabDataProvider({ children, onUnauthorized, userId }: { children: ReactNode; onUnauthorized: () => void; userId: string }) {
  const { pathname } = useLocation();
  const [groups, loadGroups, groupsResource] = useTabResource<MyGroup[]>("/groups", onUnauthorized);
  useLiveGroups(userId, pathname, groups, groupsResource);
  const [invites, loadInvites] = useTabResource<MyInvite[]>("/invites", onUnauthorized);
  const [conversations, loadConversations, inbox] = useTabResource("/conversations", onUnauthorized, NO_CONVERSATIONS);
  const resetInbox = useLiveInbox(userId, inbox, loadConversations, onUnauthorized);
  const refreshGroups = useCallback(
    (mode?: Refresh) => Promise.all([loadGroups(mode), loadInvites(mode)]).then(() => {}),
    [loadGroups, loadInvites],
  );

  useLayoutEffect(() => {
    if (pathname === "/grupos") refreshGroups();
    if (pathname === "/mensajes") loadConversations();
  }, [pathname, refreshGroups, loadConversations]);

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
    return () => {
      for (const event of GROUP_EVENTS) {
        socket.off(event, event === "group:removed" || event === "group:gone" ? groupAccessLost : groupsChanged);
      }
      socket.io.off("reconnect", onReconnect);
    };
  }, [loadConversations, refreshGroups]);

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
    resetInbox();
  }

  return (
    <TabDataContext.Provider value={{ groups, invites, conversations, refreshGroups, refreshConversations: loadConversations, setConversationFavorite, markGroupMuted, refreshAfterBlock }}>
      {children}
    </TabDataContext.Provider>
  );
}
