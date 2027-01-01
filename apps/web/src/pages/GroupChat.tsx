import { GroupTagList } from "../features/groups/GroupTags";
import { copyText } from "../features/chat/copyText";
import { groupOutbox, newMessageKey, SendFailure, usePending, useTimeline } from "../features/messages/outbox";
import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, useParams } from "react-router";
import { UserName } from "../components/UserName";
import { isLoadFailure, LoadError, useRetryOnReconnect } from "../components/LoadError";
import { api, ApiError, getSocket, upload, type GroupInfo, type GroupMessage, type PollEvent, type ReactionEvent } from "../api";
import { myReaction, ReactionBar, ReactionPicker } from "../components/Reactions";
import { useMe } from "../App";
import { useScreenTiming } from "../features/metrics/screenTiming";
import { Avatar } from "../components/Avatar";
import { GroupMessageText } from "../features/groups/GroupMessageText";
import { editGroupDraft, emptyGroupDraft, trimGroupDraft, useGroupMentionSuggestions } from "../features/groups/GroupMentionSuggestions";
import { GroupAvatar } from "../components/GroupAvatar";
import { AtIcon, BackIcon, ChevronDownIcon, ClockIcon, ImageIcon, ReplyIcon } from "../components/Icons";
import { JoinButton } from "../components/JoinButton";
import { InvitePeopleSheet } from "../components/Invite";
import { ReportDialog } from "../components/ReportDialog";
import { GroupActions } from "../features/groups/GroupActions";
import { GroupAudioComposer } from "../features/groups/GroupAudioComposer";
import { SaveAudioDialog } from "../features/groups/SaveAudioDialog";
import { GroupVoiceMessage } from "../features/groups/GroupVoiceMessage";
import { slowModeRate, slowModeText } from "../features/groups/groupRules";
import { openingPosition } from "../features/groups/openGroup";
import { SavedPhrasesButton, SavedPhrasesMenu } from "../features/phrases/SavedPhrases";
import { useMemoryDraft } from "../features/chat/useDraft";
import { useFocusOnOpen } from "../features/chat/useFocusOnOpen";
import { useKeyboardAfterSend } from "../features/chat/useKeyboardAfterSend";
import { useMessageActions } from "../features/chat/useMessageActions";
import { mergeGestures, useSwipeToReply } from "../features/chat/useSwipeToReply";
import { CreatePollButton, CreatePollDialog } from "../features/polls/CreatePollDialog";
import { PollCard } from "../features/polls/PollCard";
import { applyMyVote, applyPollTotals } from "../features/polls/polls";
import { useMessageMenuPosition } from "../useMessageMenuPosition";
import { GroupPhotoFeed } from "../features/groups/GroupPhotoFeed";
import { PHOTO_ACCEPT, preparePhotoForUpload } from "../features/photos/preparePhoto";
import { useSectionBack } from "../useSectionBack";
import { markBack, usePageTransition } from "../features/navigation/pageTransition";
import { useNewArrivals } from "../features/messages/useNewArrivals";
import { useExplicitBlur } from "../features/explicit/useExplicitBlur";
import { AiChip } from "../features/photos/AiChip";
import { PhotoPreviewDialog } from "../features/photos/PhotoPreviewDialog";
import { PASTE_KEYS, usePastedPhoto } from "../features/photos/usePastedPhoto";
import { useDesktop } from "../features/desktop/useDesktop";
import { aiFieldsFor } from "../features/photos/aiOrigin";
import { useChatPlace, useReturnPlace } from "../features/messages/useChatPlace";
import { useBottomAnchor } from "../features/messages/useBottomAnchor";
import { cachedGroup, forgetGroup, rememberGroup } from "../features/groups/groupCache";
import { chatDateFormat, chatDay, useChatToday } from "../features/messages/chatDates";
import { useTabData } from "../features/navigation/tabData";
import { WrappedPoll } from "../features/wrapped/WrappedPoll";
import { isChristmasSeason, isNewYear, useNochebuenaGroup } from "../features/awareness/christmas";
import { ChristmasLights } from "../features/awareness/ChristmasLights";
import { FallingStars } from "../features/awareness/FallingStars";
import { MidnightMoment } from "../features/awareness/MidnightMoment";
import { ToastShower } from "../features/awareness/ToastShower";
import { HelpLine } from "../features/awareness/HelpLine";
import { isPromptQuote, promptQuoteId } from "@mortero/shared/nightPrompts";
import { NightPromptCard } from "../features/awareness/NightPromptCard";
import { RestActions } from "../features/awareness/RestActions";
import { festiveTime, RestNotice, useRestNotice } from "../features/awareness/RestNotice";

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function fmtCountdown(ms: number) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

type HistoryPage = { messages: GroupMessage[]; hasMore: boolean };
type QuoteWindow = HistoryPage & { hasNewer: boolean };

const groupQuoteBody = (message: GroupMessage) => message.audio ? "Nota de voz" : message.photo ? "Foto" : message.body;

export function GroupChat() {
  const { id = "general" } = useParams();
  return <GroupChatThread key={id} id={id} />;
}

function GroupChatThread({ id }: { id: string }) {
  const { me } = useMe();
  const blurOf = useExplicitBlur();
  const { markGroupMuted, groups, openedMentions, refreshGroups } = useTabData();
  const scope = JSON.stringify([me?.user.id, id]);
  const pending = usePending(groupOutbox, scope);
  const nav = useNavigate();
  const goBack = useSectionBack("/grupos");
  const enter = usePageTransition();
  // Si ya se abrió este grupo, se muestra lo último que se vio mientras llega lo nuevo
  const [cached] = useState(() => cachedGroup(scope));
  const [info, setInfo] = useState<GroupInfo | null>(cached?.info ?? null);
  const [infoTick, setInfoTick] = useState(0);
  const nochebuenaGroup = useNochebuenaGroup();
  const closing = useRestNotice(info?.closing);
  const [confirmed, setMessages] = useState<GroupMessage[]>(cached?.history?.messages ?? []);
  const { messages, pendingByMessage, remember, forget } = useTimeline(confirmed, pending, me?.user.id);
  const [quoteWindow, setQuoteWindow] = useState<QuoteWindow | null>(null);
  const visibleMessages = quoteWindow?.messages ?? messages;
  const [queued, setQueued] = useState<GroupMessage[]>(cached?.history?.queued ?? []);
  const [historyReady, setHistoryReady] = useState(Boolean(cached?.history));
  useScreenTiming("chat-grupo", historyReady);
  // Los mensajes que llegan después de abrir el chat entran animados (el historial y las páginas cargadas no)
  const { arrivals, settle } = useNewArrivals(visibleMessages.map((m) => m.idempotencyKey ?? m.id), historyReady, id);
  const [hasMore, setHasMore] = useState(cached?.history?.hasMore ?? false);
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useMemoryDraft(`group:${me?.user.id ?? ""}:${id}`, emptyGroupDraft, editing === null);
  const { text } = draft;
  const [phrasesOpen, setPhrasesOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [notice, setNotice] = useState<{ kind: "info" | "error"; text: string } | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [replyTo, setReplyTo] = useState<GroupMessage["replyTo"]>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const keyboard = useKeyboardAfterSend(inputRef);
  useFocusOnOpen(inputRef);
  const mentionPicker = useGroupMentionSuggestions(id, draft, (next, caret) => {
    flushSync(() => setDraft(next));
    inputRef.current?.focus({ preventScroll: true });
    inputRef.current?.setSelectionRange(caret, caret);
  });
  const today = useChatToday();

  async function copyMessage(text: string) {
    setMenuFor(null);
    const ok = await copyText(text);
    setNotice(ok ? { kind: "info", text: "Mensaje copiado." } : { kind: "error", text: "No se pudo copiar el mensaje." });
  }

  function startReply(m: GroupMessage) {
    startQuote({ id: m.id, authorName: m.author.name, body: groupQuoteBody(m)?.slice(0, 160) ?? null });
  }

  /** Escribir citando un mensaje o la consigna del momento. */
  function startQuote(quote: NonNullable<GroupMessage["replyTo"]>) {
    setMenuFor(null);
    setEditing(null);
    setReplyTo(quote);
    inputRef.current?.focus({ preventScroll: true });
  }

  function highlightMessage(messageId: string) {
    const el = document.getElementById(`gm-${messageId}`);
    if (!el) return false;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    el.classList.add("gmsg--flash");
    setTimeout(() => el.classList.remove("gmsg--flash"), 1400);
    return true;
  }

  function cancelHistoryRequest() {
    historyRequest.current?.abort();
    historyRequest.current = null;
    setFindingQuote(false);
  }

  function jumpToEnd() {
    cancelHistoryRequest();
    stickToBottom.current = true;
    flushSync(() => setQuoteWindow(null));
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }

  function resumeLiveHistory(history: GroupMessage[], moreBefore: boolean) {
    const last = history.at(-1)!;
    setMessages(live => [...history, ...live.filter(message =>
      message.scheduledAt > last.scheduledAt ||
      (message.scheduledAt === last.scheduledAt && message.id > last.id)
    )]);
    setHasMore(moreBefore);
    setQuoteWindow(null);
  }

  async function jumpToQuote(quote: NonNullable<GroupMessage["replyTo"]>) {
    if (quote.body === null && !document.getElementById(`gm-${quote.id}`)) {
      cancelHistoryRequest();
      setNotice({ kind: "info", text: quote.beforeOpening ? "Ese mensaje es de antes de que el grupo se abriera." : "El mensaje citado ya no está disponible." });
      return;
    }
    await jumpTo(quote.id);
  }

  async function jumpTo(messageId: string) {
    cancelHistoryRequest();
    if (highlightMessage(messageId)) return;
    setFindingQuote(true);
    await requestHistory<QuoteWindow>(new URLSearchParams({ around: messageId }), page => {
      stickToBottom.current = false;
      flushSync(() => {
        if (page.hasNewer) setQuoteWindow(page);
        else resumeLiveHistory(page.messages, page.hasMore);
      });
      highlightMessage(messageId);
    });
  }

  function jumpToMention() {
    const [next, ...rest] = mentionQueue ?? [];
    if (!next) return;
    setMentionQueue(rest);
    void jumpTo(next);
  }

  async function requestHistory<T>(query: URLSearchParams, apply: (page: T) => void, quiet = false) {
    if (historyRequest.current) return;
    const request = new AbortController();
    historyRequest.current = request;
    try {
      const page = await api<T>(`/groups/${id}/messages?${query}`, { signal: request.signal });
      if (!request.signal.aborted) apply(page);
    } catch (err) {
      if (!request.signal.aborted && !quiet) setNotice({ kind: "error", text: (err as Error).message });
    } finally {
      if (historyRequest.current === request) {
        historyRequest.current = null;
        setFindingQuote(false);
      }
    }
  }

  function updatePublished(update: (list: GroupMessage[]) => GroupMessage[]) {
    setMessages(update);
    setQuoteWindow(page => page && { ...page, messages: update(page.messages) });
  }

  /** Abre (o crea) la charla privada con quien escribió el mensaje. */
  async function writePrivately(userId: string) {
    setMenuFor(null);
    try {
      const { id: convId } = await api<{ id: string }>("/conversations", { method: "POST", json: { userId } });
      nav(`/mensajes/${convId}`);
    } catch {
      alert("No se pudo abrir la charla. Probá de nuevo.");
    }
  }
  const groupPhotoInput = useRef<HTMLInputElement>(null);
  const [sendingPhoto, setSendingPhoto] = useState(false);
  const desktop = useDesktop();
  const canSendPhotos = Boolean(info?.role && info.photoPilot && !info.photoUploadsPaused);
  // En la compu: la foto que se pegó o se arrastró al chat, hasta que se confirma
  const [pastedPhoto, setPastedPhoto] = useState<{ file: File; chosen: number } | null>(null);
  const draggingPhoto = usePastedPhoto({
    enabled: canSendPhotos && !sendingPhoto,
    onPhoto: (file, chosen) => { setNotice(null); setPastedPhoto({ file, chosen }); },
    onError: (text) => setNotice({ kind: "error", text }),
  });
  // El visor de fotos del grupo: la foto que se tocó, o "todas" si se abrió desde el menú
  const [viewingPhoto, setViewingPhoto] = useState<GroupMessage | "todas" | null>(null);
  const [reporting, setReporting] = useState<GroupMessage | null>(null);
  const [savingAudio, setSavingAudio] = useState<string | null>(null);
  const [reportingGroupId, setReportingGroupId] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const listRef = useRef<HTMLDivElement>(null);
  const messageActions = useMessageActions(menuFor, setMenuFor);
  const swipeToReply = useSwipeToReply();
  const positionMessageMenu = useMessageMenuPosition(listRef, setMenuFor);
  const [findingQuote, setFindingQuote] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const [showJumpToEnd, setShowJumpToEnd] = useState(false);
  // Menciones sin leer al abrir el chat, para el botón de @. Se toman antes de que el grupo quede leído.
  const [mentionQueue, setMentionQueue] = useState<string[] | null>(null);
  const historyRequest = useRef<AbortController | null>(null);
  // Al volver de un perfil o de los detalles del grupo, el chat queda donde estaba y no al final
  const place = useReturnPlace(scope);
  const stickToBottom = useRef(!place);
  const [refreshed, setRefreshed] = useState(false);

  // Corre antes que el efecto de useLiveGroups que marca el grupo como leído, así toma las menciones a tiempo. Si esta
  // pantalla todavía estaba bajando, ya se marcó: las que tenía quedaron en openedMentions
  const groupMentions = groups?.find((g) => g.id === id)?.mentions;
  useLayoutEffect(() => {
    if (mentionQueue === null && groupMentions) setMentionQueue([...new Set([...(openedMentions.current.get(id) ?? []), ...groupMentions])]);
  }, [groupMentions, id, mentionQueue, openedMentions]);
  useEffect(() => {
    const opened = openedMentions.current;
    return () => { opened.delete(id); };
  }, [id, openedMentions]);

  // Si me mencionan mientras miro mensajes viejos, se suma al botón de @
  useEffect(() => {
    const s = getSocket();
    const onMention = ({ groupId, messageId }: { groupId: string; messageId: string }) => {
      if (groupId !== id || stickToBottom.current) return;
      setMentionQueue((queue) => queue?.includes(messageId) ? queue : [...(queue ?? []), messageId]);
    };
    s.on("group:mention", onMention);
    return () => { s.off("group:mention", onMention); };
  }, [id]);

  const isMember = Boolean(info?.role);
  const isMod = info?.role === "owner" || info?.role === "moderator";
  // Un grupo recién creado: en vez de "nadie habló", la forma de sumar gente
  const alone = Boolean(info && isMod && !info.isGeneral && info.memberCount === 1);
  const [inviting, setInviting] = useState(false);

  // Info del grupo (se recarga cuando cambian solicitudes o roles)
  useEffect(() => {
    let alive = true;
    api<GroupInfo>(`/groups/${id}`)
      .then((g) => alive && setInfo(g))
      .catch((error) => {
        if (!alive) return;
        // Sin señal no se cierra el grupo: se puede reintentar, y lo que ya estaba cargado sigue a la vista
        if (isLoadFailure(error)) {
          setLoadFailed(true);
          return;
        }
        forgetGroup(scope);
        nav("/grupos", { replace: true });
      });
    return () => {
      alive = false;
    };
  }, [id, infoTick, nav, scope]);

  // La info queda en memoria con cada cambio (también al silenciar), para mostrarla enseguida al volver
  useEffect(() => {
    if (info?.id === id) rememberGroup(scope, { info });
  }, [id, info, scope]);

  // Al volver a abrir el grupo, que esté lo último que se vio (también lo que llegó en vivo)
  const latest = useRef({ messages: confirmed, queued, hasMore, ready: historyReady });
  latest.current = { messages: confirmed, queued, hasMore, ready: historyReady };
  useEffect(() => () => {
    const { ready, ...history } = latest.current;
    if (ready) rememberGroup(scope, { history });
  }, [scope]);

  useEffect(() => {
    const s = getSocket();
    const bump = (p: { groupId: string }) => p.groupId === id && setInfoTick((t) => t + 1);
    const kicked = (p: { groupId: string }) => {
      if (p.groupId !== id) return;
      nav("/grupos", { replace: true });
    };
    for (const ev of ["group:request", "group:role", "group:accepted", "group:rejected"]) s.on(ev, bump);
    s.on("group:removed", kicked);
    // El grupo se borró o se vació (Nadie brinda solo entre noche y noche): se vuelve a pedir. Si ya no existe, el
    // pedido falla y lleva a Grupos; si descansa, queda abierto con el agradecimiento.
    s.on("group:gone", bump);
    return () => {
      for (const ev of ["group:request", "group:role", "group:accepted", "group:rejected"]) s.off(ev, bump);
      s.off("group:removed", kicked);
      s.off("group:gone", bump);
    };
  }, [id, nav]);

  // El historial se pide junto con la info del grupo, sin esperarla: si no sos parte, el servidor dice que no
  // y no se muestra nada. Al entrar al grupo (isMember pasa a true), se vuelve a pedir.
  const refreshHistoryRef = useRef<() => Promise<void>>(async () => {});
  const [loadFailed, setLoadFailed] = useState(false);
  function retryLoad() {
    setLoadFailed(false);
    setNotice(null);
    setInfoTick((t) => t + 1);
    void refreshHistoryRef.current();
  }
  useRetryOnReconnect(loadFailed, retryLoad);
  const wasMember = useRef<boolean | null>(null);
  useEffect(() => {
    if (!info) return;
    if (isMember && wasMember.current === false) void refreshHistoryRef.current();
    wasMember.current = isMember;
  }, [info, isMember]);

  useEffect(() => {
    let request: AbortController | undefined;
    let firstLoad = true;
    type Update = (list: GroupMessage[]) => GroupMessage[];
    // Mientras se pide el historial, los eventos que llegan se guardan para aplicarlos sobre la respuesta
    let publishedChanges: Update[] | null = [];
    let queuedChanges: Update[] | null = [];
    function livePublished(change: Update, alsoQuoteWindow = false) {
      publishedChanges?.push(change);
      if (alsoQuoteWindow) updatePublished(change);
      else setMessages(change);
    }
    function liveQueued(change: Update) {
      queuedChanges?.push(change);
      setQueued(change);
    }
    setFindingQuote(false);
    setQuoteWindow(null);
    setViewingPhoto(null);

    /** Pide el historial y la cola. */
    async function refreshHistory() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      const published: Update[] = [];
      const queuedUpdates: Update[] = [];
      publishedChanges = published;
      queuedChanges = queuedUpdates;
      try {
        const d = await api<{ messages: GroupMessage[]; queued: GroupMessage[]; hasMore: boolean }>(
          `/groups/${id}/messages`, { signal: controller.signal, cache: "no-store" },
        );
        if (controller.signal.aborted) return;
        for (const m of [...d.messages, ...d.queued]) {
          if (m.author.id === me?.user.id) groupOutbox.acknowledge(scope, m);
        }
        setHistoryReady(true);
        if (firstLoad && !place) stickToBottom.current = true;
        firstLoad = false;
        setRefreshed(true);
        const oldest = d.messages[0];
        setMessages((current) => {
          const overlap = oldest && current.some((m) => m.id === oldest.id);
          const older = d.hasMore && overlap ? current.filter((m) => m.scheduledAt < oldest.scheduledAt) : [];
          return published.reduce((list, change) => change(list), [...older, ...d.messages]);
        });
        setQueued(queuedUpdates.reduce((list, change) => change(list), d.queued));
        setHasMore(d.hasMore);
        rememberGroup(scope, { history: { messages: d.messages, queued: d.queued, hasMore: d.hasMore } });
      } catch (error) {
        if (controller.signal.aborted) return;
        // Todavía no sos parte: la pantalla muestra cómo unirte
        if (error instanceof ApiError && error.status === 403) {
          forgetGroup(scope);
          return;
        }
        if (isLoadFailure(error)) {
          setLoadFailed(true);
          setNotice({ kind: "error", text: "No se pudieron cargar los mensajes. Revisá tu conexión." });
        } else setNotice({ kind: "error", text: (error as Error).message });
      } finally {
        if (request === controller) {
          publishedChanges = null;
          queuedChanges = null;
        }
      }
    }

    const s = getSocket();
    // Al volver la conexión después de un corte, se pide todo de nuevo por si se perdieron eventos
    let lostConnection = false;
    const onDisconnect = () => { lostConnection = true; };
    const onReconnect = () => {
      // La info también, aunque sea la primera conexión: mientras no la había, el grupo se pudo abrir y hay que avisarlo
      setInfoTick((t) => t + 1);
      if (!lostConnection) return;
      lostConnection = false;
      void refreshHistory();
    };
    s.on("disconnect", onDisconnect);
    s.on("connect", onReconnect);
    refreshHistoryRef.current = refreshHistory;
    void refreshHistory();
    const onMessage = (m: GroupMessage) => {
      if (m.groupId !== id) return;
      if (m.author.id === me?.user.id) groupOutbox.acknowledge(scope, m);
      liveQueued((q) => q.filter((x) => x.id !== m.id));
      livePublished((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
    };
    const onQueued = (m: GroupMessage) => {
      if (m.groupId !== id) return;
      if (m.author.id === me?.user.id) {
        forget(m.idempotencyKey ?? m.id);
        groupOutbox.acknowledge(scope, m);
      }
      liveQueued((q) => {
        const rest = q.filter((x) => x.id !== m.id);
        return [...rest, m].sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt));
      });
    };
    const onCancelled = (p: { id: string; groupId: string }) => {
      if (p.groupId === id) liveQueued((q) => q.filter((x) => x.id !== p.id));
    };
    const onDeleted = (p: { id: string; groupId: string }) => {
      if (p.groupId === id) livePublished((list) => list.filter((x) => x.id !== p.id), true);
    };
    const stopWatching = groupOutbox.watchConfirmations(scope, (m) => {
      if (m.status === "queued") onQueued(m);
      if (m.status === "published") onMessage(m);
    });
    s.on("group:message", onMessage);
    s.on("group:queued", onQueued);
    s.on("group:cancelled", onCancelled);
    s.on("group:deleted", onDeleted);
    const onPhotoVisibility = (p: { id: string; groupId: string; hidden: boolean }) => {
      if (p.groupId !== id) return;
      livePublished((list) => list.map((m) => m.id === p.id ? { ...m, photo: p.hidden ? "hidden" : "available" } : m), true);
    };
    const onPhotoPilot = (p: { groupId: string; paused: boolean }) => {
      if (p.groupId === id) setInfo((current) => current?.id === id ? { ...current, photoUploadsPaused: p.paused } : current);
    };
    s.on("group:photo-visibility", onPhotoVisibility);
    s.on("group:photo-pilot", onPhotoPilot);
    const onDirectEntry = (p: { groupId: string; paused: boolean }) => {
      if (p.groupId === id) setInfo((current) => current?.id === id ? { ...current, directEntry: p.paused ? "paused" : "open" } : current);
    };
    s.on("group:direct-entry", onDirectEntry);
    const onOpen = (p: { groupId: string; openToAll: boolean; openedAt: string | null }) => {
      if (p.groupId === id) setInfo((current) => current?.id === id ? { ...current, openToAll: p.openToAll, openedAt: p.openedAt } : current);
    };
    s.on("group:open", onOpen);
    const onRules = (p: { groupId: string; rules: GroupInfo["rules"] }) => {
      if (p.groupId === id) setInfo((current) => current?.id === id ? { ...current, rules: p.rules } : current);
    };
    s.on("group:rules", onRules);
    const onAudioVisibility = (p: { id: string; groupId: string; hidden: boolean }) => {
      if (p.groupId !== id) return;
      livePublished((list) => list.map((m) => m.id === p.id && m.audio ? { ...m, audio: { ...m.audio, hidden: p.hidden } } : m), true);
    };
    const onAudioPilot = (p: { groupId: string; paused: boolean }) => {
      if (p.groupId === id) setInfo((current) => current?.id === id ? { ...current, audioUploadsPaused: p.paused } : current);
    };
    s.on("group:audio-visibility", onAudioVisibility);
    s.on("group:audio-pilot", onAudioPilot);
    const onReaction = (p: ReactionEvent) => {
      if (p.scope !== "group" || p.groupId !== id) return;
      livePublished((list) => list.map((x) => (x.id === p.messageId ? { ...x, reactions: p.reactions } : x)), true);
    };
    s.on("reaction", onReaction);
    // Encuestas: llegan solo los totales; mi voto lo guarda cada pantalla
    const onPoll = (p: PollEvent) => {
      if (p.groupId === id) livePublished((list) => applyPollTotals(list, p), true);
    };
    s.on("group:poll", onPoll);
    return () => {
      stopWatching();
      request?.abort();
      s.off("disconnect", onDisconnect);
      s.off("connect", onReconnect);
      historyRequest.current?.abort();
      historyRequest.current = null;
      s.off("group:message", onMessage);
      s.off("group:queued", onQueued);
      s.off("group:cancelled", onCancelled);
      s.off("group:deleted", onDeleted);
      s.off("group:photo-visibility", onPhotoVisibility);
      s.off("group:photo-pilot", onPhotoPilot);
      s.off("group:direct-entry", onDirectEntry);
      s.off("group:open", onOpen);
      s.off("group:rules", onRules);
      s.off("group:audio-visibility", onAudioVisibility);
      s.off("group:audio-pilot", onAudioPilot);
      s.off("reaction", onReaction);
      s.off("group:poll", onPoll);
    };
  }, [id, scope]);

  // Reloj para las cuentas regresivas de la cola
  useEffect(() => {
    if (!queued.length) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [queued.length]);

  useLayoutEffect(() => {
    const el = listRef.current;
    if (el && !quoteWindow && stickToBottom.current) el.scrollTop = el.scrollHeight;
    // isMember: la lista recién aparece con la info del grupo, que puede llegar después que los mensajes
  }, [messages, queued, quoteWindow, isMember, info?.openedAt]);

  useEffect(() => {
    const end = endRef.current;
    const root = listRef.current;
    if (!end || !root) return;
    const observer = new IntersectionObserver(([entry]) => setShowJumpToEnd(!entry.isIntersecting), {
      root, rootMargin: "0px 0px 240px 0px",
    });
    observer.observe(end);
    return () => observer.disconnect();
  }, [id, isMember]);

  useChatPlace({
    scope, place, listRef, prefix: "gm-", loaded: refreshed,
    atEnd: () => stickToBottom.current && !quoteWindow,
    find: async (messageId) => {
      let found = false;
      // Se busca al entrar y otra vez con el historial: si la primera sigue en camino, la reemplaza
      cancelHistoryRequest();
      await requestHistory<QuoteWindow>(new URLSearchParams({ around: messageId }), page => {
        found = true;
        stickToBottom.current = false;
        flushSync(() => {
          if (page.hasNewer) setQuoteWindow(page);
          else resumeLiveHistory(page.messages, page.hasMore);
        });
      }, true);
      return found;
    },
    toEnd: jumpToEnd,
  });

  // Al abrir el teclado, lo último que se veía queda pegado al campo de texto
  useBottomAnchor(listRef, stickToBottom, { mounted: `${id}:${isMember}` });

  function onScroll() {
    const el = listRef.current;
    if (el) stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  }

  async function loadHistory(direction: "before" | "after") {
    const older = direction === "before";
    const edge = older ? visibleMessages[0] : visibleMessages.at(-1);
    if (!edge) return;
    const query = new URLSearchParams({ [direction]: edge.scheduledAt, cursorId: edge.id });
    await requestHistory<HistoryPage>(query, page => {
      const list = listRef.current;
      if (!list) return;
      const anchor = document.getElementById(`gm-${edge.id}`)?.querySelector(".gmsg__body");
      const top = anchor?.getBoundingClientRect().top;
      stickToBottom.current = false;
      flushSync(() => {
        if (quoteWindow && !older && !page.hasMore) {
          resumeLiveHistory([...quoteWindow.messages, ...page.messages], quoteWindow.hasMore);
        } else if (quoteWindow) {
          setQuoteWindow(current => {
            if (!current) return null;
            return older
              ? { ...current, messages: [...page.messages, ...current.messages], hasMore: page.hasMore }
              : { ...current, messages: [...current.messages, ...page.messages], hasNewer: page.hasMore };
          });
        } else {
          setMessages(current => [...page.messages, ...current]);
          setHasMore(page.hasMore);
        }
      });
      if (anchor && top !== undefined) list.scrollTop += anchor.getBoundingClientRect().top - top;
    });
  }

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const { body, mentions } = trimGroupDraft(draft);
    if (!body || !me) return;
    // Mandar con el botón le saca el foco al campo y cierra el teclado. Se lo devolvemos.
    keyboard.restore();
    if (!editing && info && queued.length >= info.rules.maxQueued) {
      setNotice({ kind: "info", text: "Tu cola está llena. Esperá a que salga un mensaje o cancelá uno." });
      return;
    }
    setNotice(null);
    setDraft(emptyGroupDraft);
    mentionPicker.close();
    const quote = replyTo;
    setReplyTo(null);
    if (editing) {
      setEditing(null);
      try {
        await api(`/groups/${id}/messages/${editing}`, { method: "PATCH", json: { body, mentions } });
      } catch (err) {
        setDraft((current) => current.text ? current : draft);
        setEditing(editing);
        setReplyTo(quote);
        setNotice({ kind: "error", text: (err as Error).message });
      }
      return;
    }

    const idempotencyKey = newMessageKey();
    remember(idempotencyKey);
    jumpToEnd();
    // Durante una ráfaga todavía no sabemos cuáles de los envíos van a ocupar un turno.
    const inFlight = pending.filter((entry) => !entry.failure).length;
    groupOutbox.add({
      scope,
      waitForConfirmation: !historyReady || !info || queued.length + inFlight >= info.rules.maxQueued,
      message: {
        id: idempotencyKey, idempotencyKey, groupId: id, body, mentions, status: "published", scheduledAt: new Date().toISOString(),
        author: { id: me.user.id, name: me.profile?.displayName ?? me.user.name, photo: me.photos.find((p) => !p.isPrivate)?.thumb ?? null },
        replyTo: quote,
        reactions: [],
      },
      submit: async () => {
        try {
          const result = await api<{ message: GroupMessage; reasons: string[] }>(`/groups/${id}/messages`, {
            method: "POST", headers: { "Idempotency-Key": idempotencyKey }, json: { body, mentions, replyToId: quote?.id },
          });
          if (result.message.status === "queued") {
            const why = result.reasons.length ? ` (${result.reasons.join(", ")})` : "";
            setNotice({ kind: "info", text: `Tu mensaje quedó en cola${why}. Sale solo cuando te toque.` });
          }
          return result.message;
        } catch (error) {
          if (!(error instanceof ApiError && error.status === 429)) throw error;
          setNotice({ kind: "info", text: error.message });
          setDraft((current) => current.text ? current : draft);
          return null;
        }
      },
    });
  }

  /** Publica un mensaje o una encuesta. Si te toca esperar, queda en cola como cualquier mensaje. */
  async function post(json: { body: string; replyToId?: string; poll?: { options: string[] } }) {
    const r = await api<{ message: GroupMessage; reasons: string[] }>(`/groups/${id}/messages`, { method: "POST", json });
    jumpToEnd();
    if (r.message.status === "queued") {
      setQueued((q) => (q.some((x) => x.id === r.message.id) ? q : [...q, r.message]));
      const why = r.reasons.length ? ` (${r.reasons.join(", ")})` : "";
      setNotice({
        kind: "info",
        text: json.poll
          ? `Tu encuesta quedó en cola${why}. Sale sola cuando te toque.`
          : `Tu mensaje quedó en cola${why}. Sale solo cuando te toque.`,
      });
    } else {
      setMessages((list) => (list.some((x) => x.id === r.message.id) ? list : [...list, r.message]));
    }
  }

  async function createPoll(question: string, options: string[]) {
    setNotice(null);
    await post({ body: question, poll: { options } });
  }

  /** Votar, cambiar el voto o sacarlo (option = null). */
  async function vote(m: GroupMessage, option: number | null) {
    const same = option !== null && m.poll?.myVote === option;
    if (same) return;
    try {
      const r = await api<{ counts: number[]; total: number; myVote: number | null }>(
        `/groups/${id}/polls/${m.id}/vote`, { method: "PUT", json: { option } },
      );
      updatePublished((list) => applyMyVote(list, m.id, r));
    } catch (e) {
      setNotice({ kind: "error", text: (e as Error).message });
    }
  }

  async function sendPhoto(file: File | undefined) {
    if (!file || sendingPhoto || !info?.photoPilot || info.photoUploadsPaused) return;
    setSendingPhoto(true);
    setNotice(null);
    try {
      // Si la convierte (HEIC a JPG) se pierden los metadatos: la marca de IA se lee del original
      const { message } = await upload<{ message: GroupMessage }>(`/groups/${id}/messages/photo`, await preparePhotoForUpload(file), await aiFieldsFor(file));
      jumpToEnd();
      if (message.status === "queued") {
        setQueued((list) => list.some((m) => m.id === message.id) ? list : [...list, message]);
        setNotice({ kind: "info", text: "Tu foto quedó en cola. Sale cuando te toque." });
      } else {
        setMessages((list) => list.some((m) => m.id === message.id) ? list : [...list, message]);
      }
    } catch (error) {
      setNotice({ kind: "error", text: (error as Error).message });
    } finally {
      setSendingPhoto(false);
    }
  }

  async function sendAudio(file: File, key: string) {
    setNotice(null);
    const { message } = await upload<{ message: GroupMessage }>(`/groups/${id}/messages/audio`, file,
      replyTo ? { replyToId: replyTo.id } : {}, { "Idempotency-Key": key });
    setReplyTo(null);
    jumpToEnd();
    if (message.status === "queued") {
      setQueued((list) => list.some((m) => m.id === message.id) ? list : [...list, message]);
      setNotice({ kind: "info", text: "Tu nota quedó en cola. Sale cuando te toque." });
    } else if (message.status === "published") {
      setMessages((list) => list.some((m) => m.id === message.id) ? list : [...list, message]);
    }
  }

  async function setAttachmentPause(kind: "photo" | "audio", paused: boolean) {
    try {
      await api(`/groups/${id}/${kind}-pilot`, { method: "PUT", json: { paused } });
      const change = kind === "audio" ? { audioUploadsPaused: paused } : { photoUploadsPaused: paused };
      setInfo((current) => current?.id === id ? { ...current, ...change } : current);
    } catch (error) {
      setNotice({ kind: "error", text: (error as Error).message });
    }
  }

  /** Cortar o reabrir el ingreso directo a "Nadie brinda solo". Quien ya entró, se queda. */
  async function setDirectEntryPause(paused: boolean) {
    try {
      await api(`/groups/${id}/direct-entry`, { method: "PUT", json: { paused } });
      setInfo((current) => current?.id === id ? { ...current, directEntry: paused ? "paused" : "open" } : current);
      setNotice({ kind: "info", text: paused ? "Ingreso directo cerrado. Ahora se entra con solicitud." : "Ingreso directo abierto. Se entra sin esperar." });
    } catch (error) {
      setNotice({ kind: "error", text: (error as Error).message });
    }
  }

  async function cancel(m: GroupMessage) {
    setNotice(null);
    try {
      await api(`/groups/${id}/messages/${m.id}?onlyQueued=1`, { method: "DELETE" });
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setNotice({ kind: "info", text: error.message });
        setQueued((q) => q.filter((x) => x.id !== m.id));
        return;
      }
      setNotice({ kind: "error", text: "No se pudo confirmar la cancelación. Probá de nuevo." });
      return;
    }
    setQueued((q) => q.filter((x) => x.id !== m.id));
    if (editing === m.id) {
      setEditing(null);
      setDraft(emptyGroupDraft);
    }
  }

  /** Poner, cambiar o sacar mi reacción (si toco la que ya tenía, se saca). */
  async function react(m: GroupMessage, kind: string) {
    setMenuFor(null);
    try {
      const { reactions } = await api<{ reactions: GroupMessage["reactions"] }>(`/reactions/group/${m.id}`, { method: "PUT", json: { kind } });
      updatePublished((list) => list.map((x) => (x.id === m.id ? { ...x, reactions } : x)));
    } catch (e) {
      setNotice({ kind: "error", text: (e as Error).message });
    }
  }

  async function remove(m: GroupMessage) {
    setMenuFor(null);
    setNotice(null);
    try {
      await api(`/groups/${id}/messages/${m.id}`, { method: "DELETE" });
    } catch {
      setNotice({ kind: "error", text: "No se pudo confirmar el borrado. Probá de nuevo." });
      return;
    }
    updatePublished((list) => list.filter((x) => x.id !== m.id));
  }

  /** Expulsar desde el chat, sin buscar a la persona en la lista de integrantes. El servidor decide si se puede. */
  async function kick(m: GroupMessage) {
    setMenuFor(null);
    if (!confirm(`¿Expulsar a ${m.author.name} del grupo? Va a tener que esperar para volver a pedir entrar.`)) return;
    setNotice(null);
    try {
      await api(`/groups/${id}/members/${m.author.id}`, { method: "DELETE" });
      setNotice({ kind: "info", text: `${m.author.name} ya no está en el grupo.` });
    } catch (err) {
      setNotice({ kind: "error", text: (err as Error).message });
    }
  }

  if (!info) {
    if (!loadFailed) return <div className="chat" />;
    return (
      <div className="page">
        <header className="topbar topbar--thread">
          <button type="button" className="iconbtn" onClick={goBack} aria-label="Volver a Grupos"><BackIcon /></button>
        </header>
        <div className={`page__body ${enter}`}><LoadError title="No se pudo cargar el grupo" onRetry={retryLoad} /></div>
      </div>
    );
  }
  // El grupo de Nochebuena compartida, en sus fechas, con colores y lucecitas de Navidad
  const christmas = info.id === nochebuenaGroup && isChristmasSeason();
  // El 31 y el 1 se viste de Año Nuevo: noche con estrellitas que caen en vez de las lucecitas
  const newYear = christmas && isNewYear();
  const rulesText = slowModeText(info.rules);

  const dateLine = (date: Date) => {
    const day = chatDay(date);
    return <time className="chat__date" dateTime={day}>{day === today ? "Hoy" : chatDateFormat.format(date)}</time>;
  };
  // El aviso de que el grupo se abrió, entre los mensajes de antes y los de después
  const openedDate = info.openedAt ? new Date(info.openedAt) : null;
  const openingAt = !historyReady ? null : openingPosition(visibleMessages, info.openedAt, { hasMore: quoteWindow?.hasMore ?? hasMore, hasNewer: quoteWindow?.hasNewer ?? false });
  const openedNotice = <p className="chat__opened">Este grupo ahora es abierto: cualquiera puede entrar</p>;
  /** El aviso con su fecha, si el mensaje anterior es de otro día. */
  const openedOn = (date: Date, prev: GroupMessage | undefined) => <>
    {(!prev || chatDay(new Date(prev.scheduledAt)) !== chatDay(date)) && dateLine(date)}
    {openedNotice}
  </>;

  function changeMuted(muted: boolean) {
    setInfo((current) => current?.id === id ? { ...current, muted } : current);
    // También en la lista de Mis grupos: si no, el grupo silenciado seguía sumando en la barra de abajo
    markGroupMuted(id, muted);
  }

  // Vista previa para quien todavía no es miembro del grupo, y para todo el mundo mientras el grupo descansa
  if (!isMember || info.resting) {
    return (
      <div className="page">
        <header className="topbar topbar--thread">
          <button className="iconbtn" onClick={() => { markBack(); if (window.history.state?.idx > 0) nav(-1); else nav("/grupos?ver=todos"); }} aria-label="Volver"><BackIcon /></button>
          <h1 className="topbar__title topbar__title--sm">{info.name}</h1>
        </header>
        <div className={`preview page__body ${enter}`}>
          <GroupAvatar name={info.name} photo={info.photo} explicit={info.photoExplicit} general={info.isGeneral} size="big" hat={newYear} />
          {info.photo && <AiChip origin={info.photoAi} className="ai-chip--inline" />}
          <h2>{info.name}</h2>
          {info.description && <p className="muted group-description">{info.description}</p>}
          <GroupTagList tags={info.tags} />
          {/* Cada dato entero en su renglón: si no entraba, "min" quedaba solo abajo */}
          <p className="muted small preview__meta">
            <span>{info.memberCount} {info.memberCount === 1 ? "miembro" : "miembros"}</span>
            <span>{rulesText}</span>
          </p>
          {info.resting ? (
            <div className="preview__request">
              <p><b>¡Gracias por participar!</b></p>
              <p className="muted small">
                {info.resting.back
                  ? `El grupo se vació para arrancar de cero. Vuelve el ${festiveTime(info.resting.back)}${isMember ? ", y ya sos parte: no hace falta que vuelvas a entrar." : ": desde ahí entrás sin esperar."}`
                  : "El grupo terminó. Nos vemos en las próximas fiestas."}
              </p>
            </div>
          ) : (
          <div className="preview__request">
            {info.openEntry && <p className="muted small">{info.openToAll ? "Es un grupo abierto: entrás sin esperar." : "Hoy la puerta está abierta: entrás sin esperar."}</p>}
            {!info.openEntry && info.pending && info.pendingMessage && (
              <div className="preview__request-message">
                <h3 className="small muted">Tu mensaje</h3>
                <p className="group-description">{info.pendingMessage}</p>
              </div>
            )}
            <JoinButton g={info} onChange={() => { setInfoTick((t) => t + 1); refreshGroups("refresh"); }} />
          </div>
          )}
          <p className="small">Los mensajes de este grupo solo los ven sus miembros.</p>
          {isMember && info.resting && (
            <RestActions key={id} group={info} onMutedChange={changeMuted} onLeft={() => { setInfoTick((t) => t + 1); void refreshGroups("refresh"); }} />
          )}
          {/* Mientras descansa no hay nada para reportar: está vacío y el servidor no lo toma */}
          {!info.isGeneral && !info.resting && (
            <button type="button" className="btn btn--small btn--ghost btn--dangertext" onClick={() => setReportingGroupId(info.id)}>
              Reportar este grupo
            </button>
          )}
        </div>
        {reportingGroupId === id && !info.resting && (
          <ReportDialog groupId={info.id} name={info.name} onClose={() => setReportingGroupId(null)} />
        )}
      </div>
    );
  }

  return (
    <div className={`chat${newYear ? " anio-nuevo" : christmas ? " navidad" : ""}`}>
      {newYear && <FallingStars />}
      <header className="topbar topbar--thread topbar--linked">
        <button type="button" className="iconbtn" onClick={goBack} aria-label="Volver a Grupos"><BackIcon /></button>
        <GroupAvatar name={info.name} photo={info.photo} explicit={info.photoExplicit} general={info.isGeneral} size="sm" hat={newYear} />
        <div className="topbar__grow">
          <h1 className="topbar__title topbar__title--sm"><Link className="topbar__link" to={`/grupos/${id}/info`} state={{ fromGroupChat: true }}>{info.isGeneral ? "# " : ""}<UserName name={info.name} /></Link></h1>
          {/* El relojito ya dice "modo lento": sin repetirlo, el ritmo entra entero en el celular */}
          <p className="topbar__sub" title={rulesText}><ClockIcon /><span className="sr-only">Modo lento: </span>{slowModeRate(info.rules)}</p>
        </div>
        <GroupActions
          key={id}
          group={info}
          onMutedChange={changeMuted}
          onViewPhotos={info.photoPilot ? () => setViewingPhoto("todas") : undefined}
          onPhotoPause={info.photoPilot && isMod ? (paused) => setAttachmentPause("photo", paused) : undefined}
          onAudioPause={info.audioPilot && isMod ? (paused) => setAttachmentPause("audio", paused) : undefined}
          onDirectEntryPause={info.directEntry && isMod ? setDirectEntryPause : undefined}
          onLinkCopied={() => setNotice({ kind: "info", text: "Enlace copiado." })}
          onError={(message) => setNotice({ kind: "error", text: message })}
        />
      </header>
      {christmas && !newYear && <ChristmasLights />}
      {newYear && <MidnightMoment />}
      <ToastShower key={id} messages={messages} myId={me?.user.id} />

      <div className={`page__body ${enter}`}>
      {info.isGeneral && <WrappedPoll />}
      {christmas && <HelpLine />}
      {closing && <RestNotice closing={closing} />}
      {christmas && !closing && <NightPromptCard onAnswer={(prompt) => startQuote({ id: promptQuoteId(prompt), authorName: prompt.title, body: prompt.question })} />}

      <div className="chat__list" role="log" aria-label="Mensajes del grupo" ref={listRef} onScroll={onScroll}>
        {(quoteWindow?.hasMore ?? hasMore) && (
          <button className="btn btn--ghost btn--small chat__older" onClick={() => void loadHistory("before")}>Ver mensajes anteriores</button>
        )}
        {openedDate && openingAt === 0 && !visibleMessages.length && openedOn(openedDate, undefined)}
        {!visibleMessages.length && !queued.length && (
          <div className="empty">
            {alone ? (
              <>
                <p className="empty__title">Por ahora estás solo vos</p>
                <p className="muted">Invitá gente para arrancar la charla.</p>
                <button type="button" className="btn btn--primary" onClick={() => setInviting(true)}>Invitar gente</button>
              </>
            ) : (
              <>
                <p className="empty__title">{openedDate ? "Nadie habló desde que se abrió" : "Todavía no habló nadie"}</p>
                <p className="muted">Rompé el hielo. Acá cada uno habla a su turno, así nadie copa el chat.</p>
              </>
            )}
          </div>
        )}
        {visibleMessages.map((m, i) => {
          const entry = pendingByMessage.get(m);
          const prev = visibleMessages[i - 1];
          // Separador de fecha cuando empieza un día, como en el chat privado
          const sentAt = new Date(m.scheduledAt);
          const day = chatDay(sentAt);
          const startsDay = !prev || chatDay(new Date(prev.scheduledAt)) !== day;
          // El primero de un día nuevo no se junta con el anterior: vuelve a mostrar quién lo mandó
          const opensHere = openedDate !== null && i === openingAt;
          const grouped = !startsDay && !opensHere &&
            prev && prev.author.id === m.author.id &&
            sentAt.getTime() - new Date(prev.scheduledAt).getTime() < 5 * 60_000;
          const mine = m.author.id === me?.user.id;
          const key = m.idempotencyKey ?? m.id;
          const arrived = arrivals.has(key);
          // La cita va adentro de la burbuja del texto. Con una foto, un audio o una encuesta, va suelta arriba
          const inBubble = Boolean(m.body) && !m.poll;
          const quote = m.replyTo && (isPromptQuote(m.replyTo.id) ? (
            <div className="quote quote--static">
              <span className="quote__name">{m.replyTo.authorName}</span>
              <span className="quote__body">{m.replyTo.body}</span>
            </div>
          ) : (
            <button type="button" className="quote" onClick={() => jumpToQuote(m.replyTo!)}>
              <span className="quote__name"><UserName name={m.replyTo.authorName} /></span>
              <span className="quote__body">{m.replyTo.body ?? (m.replyTo.beforeOpening ? "Mensaje de antes de que se abriera" : "Mensaje borrado")}</span>
            </button>
          ));
          return (
            <Fragment key={key}>
            {opensHere && openedOn(openedDate, prev)}
            {startsDay && !(opensHere && chatDay(openedDate) === day) && dateLine(sentAt)}
            <div
              id={`gm-${m.id}`}
              className={`gmsg${mine ? " gmsg--mine" : ""} ${entry ? "" : "message-gesture message-swipe"} ${grouped && !m.replyTo ? "gmsg--grouped" : ""} ${arrived ? "gmsg--new" : ""}`}
              onAnimationEnd={arrived ? (e) => e.target === e.currentTarget && settle(key) : undefined}
              {...(!entry && mergeGestures(messageActions(m.id), swipeToReply(m.status === "published" ? () => startReply(m) : undefined)))}
            >
              {!entry && m.status === "published" && <span className="swipe-reply" aria-hidden="true"><ReplyIcon /></span>}
              <div className="gmsg__avatar">
                {!(grouped && !m.replyTo) && (
                  <Link to={`/perfil/${m.author.id}`} aria-label={`Ver perfil de ${m.author.name}`}>
                    <Avatar src={m.author.photo} name={m.author.name} size={36} blur={blurOf(m.author)} />
                  </Link>
                )}
              </div>
              <div className="gmsg__content">
                {!(grouped && !m.replyTo) && (
                  <div className="gmsg__meta">
                    <Link to={`/perfil/${m.author.id}`} className="gmsg__name"><UserName name={m.author.name} /></Link>
                    <time className="gmsg__time">{fmtTime(m.scheduledAt)}</time>
                  </div>
                )}
                {!inBubble && quote}
                {m.poll ? (
                  <PollCard question={m.body ?? ""} poll={m.poll} canVote={m.status === "published"} onVote={(option) => vote(m, option)} />
                ) : m.body && (
                  <div className={`bubble gmsg__bubble${mine ? " bubble--mine" : ""}`}>
                  {quote}
                  <p className="gmsg__body"><GroupMessageText text={m.body} mentions={m.mentions} canOpenLinks={m.canOpenLinks} mentionPath={entry ? undefined : `/grupos/${id}/menciones/${m.id}`} /></p>
                  </div>
                )}
                {info.photoPilot && m.photo === "available" && (
                  <div className="row gmsg__photo">
                    <AiChip origin={m.photoAi} className="ai-chip--row" />
                    <button type="button" className="btn btn--small" onClick={() => setViewingPhoto(m)}>Ver foto</button>
                    {!mine && <button type="button" className="linkbtn gmsg__report" aria-label="Reportar foto" onClick={() => setReporting(m)}>Reportar</button>}
                  </div>
                )}
                {!info.photoPilot && m.photo === "available" && <p className="muted small">Foto no disponible.</p>}
                {m.photo === "hidden" && <p className="muted small">Foto oculta. Moderación la va a revisar.</p>}
                {m.audio && (m.audio.hidden ? <p className="muted small">Nota de voz oculta. Moderación la va a revisar.</p>
                  : info.audioPilot ? (
                    <GroupVoiceMessage src={`/api/groups/${id}/messages/${m.id}/audio`}
                      label={`Nota de voz de ${m.author.name}`} seconds={m.audio.seconds} mine={mine} />
                  ) : <p className="muted small">Nota de voz no disponible.</p>)}
                <ReactionBar reactions={m.reactions ?? []} myId={me?.user.id} onToggle={(k) => react(m, k)} />
                {entry && <SendFailure failure={entry.failure} retry={() => groupOutbox.retry(entry)} dismiss={() => groupOutbox.dismiss(entry)} />}
              </div>
              {menuFor === m.id && (
                <div className="menu" id={`message-options-${m.id}`} role="menu" ref={positionMessageMenu} onClick={(e) => e.stopPropagation()}>
                  {m.status === "published" && <ReactionPicker current={myReaction(m.reactions ?? [], me?.user.id)} onPick={(k) => react(m, k)} />}
                  {m.status === "published" && <button role="menuitem" onClick={() => startReply(m)}>Responder</button>}
                  {m.body && !m.poll && <button role="menuitem" onClick={() => void copyMessage(m.body!)}>Copiar</button>}
                  {info.audioPilot && mine && m.status === "published" && m.audio && !m.audio.hidden && (
                    <button role="menuitem" onClick={() => { setMenuFor(null); setSavingAudio(m.id); }}>Guardar o compartir audio</button>
                  )}
                  {mine ? (
                    <button role="menuitem" onClick={() => remove(m)}>Borrar mensaje</button>
                  ) : (
                    <>
                      <button role="menuitem" onClick={() => writePrivately(m.author.id)}>Escribir por privado</button>
                      <Link role="menuitem" to={`/perfil/${m.author.id}`}>Ver perfil</Link>
                      <button role="menuitem" onClick={() => { setMenuFor(null); setReporting(m); }}>
                        {m.audio ? "Reportar nota de voz" : "Reportar mensaje"}
                      </button>
                      {isMod && <button role="menuitem" className="danger" onClick={() => remove(m)}>Borrar (moderación)</button>}
                      {isMod && !info.isGeneral && <button role="menuitem" className="danger" onClick={() => void kick(m)}>Expulsar del grupo</button>}
                    </>
                  )}
                </div>
              )}
            </div>
            </Fragment>
          );
        })}
        {openedDate && visibleMessages.length > 0 && openingAt === visibleMessages.length && openedOn(openedDate, visibleMessages.at(-1))}

        {quoteWindow?.hasNewer && (
          <button className="btn btn--ghost btn--small chat__older" onClick={() => void loadHistory("after")}>Ver mensajes siguientes</button>
        )}
        {!quoteWindow && queued.map((m) => {
          const ms = new Date(m.scheduledAt).getTime() - now;
          return (
            <div key={m.id} className="queued">
              {m.poll ? (
                <PollCard question={m.body ?? ""} poll={m.poll} canVote={false} onVote={() => {}} />
              ) : (
                <p className="queued__body">{m.audio ? "Nota de voz en cola" : m.photo ? "Foto en cola" : <GroupMessageText text={m.body ?? ""} mentions={m.mentions} mentionPath={`/grupos/${id}/menciones/${m.id}`} />}</p>
              )}
              <div className="queued__footer">
                <span className="queued__time"><ClockIcon /> Sale en {fmtCountdown(ms)}</span>
                <div className="queued__actions">
                  {!m.photo && !m.audio && <button className="linkbtn" onClick={() => { setReplyTo(null); setEditing(m.id); setDraft({ text: m.body ?? "", mentions: m.editableMentions ?? [] }); }}>Editar</button>}
                  <button className="linkbtn linkbtn--danger" onClick={() => cancel(m)}>Cancelar</button>
                </div>
              </div>
            </div>
          );
        })}
        <div ref={endRef} aria-hidden="true" />
      </div>
      {(showJumpToEnd || quoteWindow || findingQuote || !!mentionQueue?.length) && (
        <div className="chat__jump">
          {!!mentionQueue?.length && (
            <button type="button" className={`iconbtn chat__jump-button chat__jump-button--mention${showJumpToEnd || quoteWindow || findingQuote ? " chat__jump-button--stacked" : ""}`}
              aria-label={mentionQueue.length === 1 ? "Ir a la mención" : `Ir a la próxima mención, quedan ${mentionQueue.length}`}
              onClick={jumpToMention}>
              <AtIcon />
              {mentionQueue.length > 1 && <b className="badge" key={mentionQueue.length}>{mentionQueue.length}</b>}
            </button>
          )}
          {(showJumpToEnd || quoteWindow || findingQuote) && (
            <button type="button" className="iconbtn chat__jump-button" aria-label="Ir al último mensaje"
              onClick={jumpToEnd}>
              <ChevronDownIcon />
            </button>
          )}
        </div>
      )}

      {findingQuote && <p className="notice" role="status">Buscando el mensaje…</p>}
      {notice && (
        <div className={`notice notice--${notice.kind}`} role="status">
          <span>{notice.text}</span>
          <button className="linkbtn" onClick={() => setNotice(null)} aria-label="Cerrar aviso">✕</button>
        </div>
      )}

      <form className="composer" onSubmit={send}>
        {editing && (
          <div className="composer__editing">
            Editando un mensaje en cola
            <button type="button" className="linkbtn" onClick={() => { setEditing(null); setDraft(emptyGroupDraft); }}>Cancelar</button>
          </div>
        )}
        {replyTo && !editing && (
          <div className="composer__reply" key={replyTo.id}>
            <div className="quote quote--static">
              <span className="quote__name">Respondiendo a {isPromptQuote(replyTo.id) ? `la ${replyTo.authorName.replace("Consigna", "consigna")}` : <UserName name={replyTo.authorName} />}</span>
              <span className="quote__body">{replyTo.body}</span>
            </div>
            <button type="button" className="iconbtn" aria-label="Cancelar respuesta" onClick={() => setReplyTo(null)}>✕</button>
          </div>
        )}
        {phrasesOpen && (
          <SavedPhrasesMenu text={text} onClose={() => setPhrasesOpen(false)} onPick={(p) => { setDraft(editGroupDraft(draft, p, p.length)); setPhrasesOpen(false); inputRef.current?.focus({ preventScroll: true }); }} />
        )}
        {mentionPicker.suggestions}
        <GroupAudioComposer key={String(Boolean(info.audioPilot && !info.audioUploadsPaused))}
          userId={me?.user.id ?? ""} enabled={Boolean(info.audioPilot && !info.audioUploadsPaused && !editing)}
          hasText={Boolean(text.trim())} onTextPointerDown={keyboard.onPointerDown} onSend={sendAudio}>
          {info.photoPilot && !info.photoUploadsPaused && (
            <div className="composer__action">
              <input ref={groupPhotoInput} type="file" accept={PHOTO_ACCEPT} hidden onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = "";
                void sendPhoto(file);
              }} />
              <button type="button" className="iconbtn photo-button" aria-label="Mandar foto" disabled={sendingPhoto} onClick={() => groupPhotoInput.current?.click()}
                title={desktop ? `También podés arrastrarla al chat o pegarla con ${PASTE_KEYS}` : undefined}>
                <ImageIcon />{desktop && <span>Foto</span>}
              </button>
            </div>
          )}
          <div className="composer__action">
            <SavedPhrasesButton open={phrasesOpen} onToggle={() => setPhrasesOpen((v) => !v)} />
          </div>
          <div className="composer__action">
            <CreatePollButton disabled={Boolean(editing)} onClick={() => { setPhrasesOpen(false); setPollOpen(true); }} />
          </div>
          <textarea
            ref={inputRef}
            className="composer__input"
            aria-label={`Mensaje para #${info?.name ?? "el grupo"}`}
            rows={1}
            maxLength={1000}
            placeholder={desktop && canSendPhotos ? "Escribí un mensaje o pegá una foto…" : "Escribí un mensaje…"}
            value={text}
            aria-autocomplete="list"
            aria-controls={mentionPicker.controls}
            aria-activedescendant={mentionPicker.activeOption}
            onBlur={mentionPicker.onBlur}
            onFocus={mentionPicker.onFocus}
            onSelect={(e) => mentionPicker.trackSelection(e.currentTarget)}
            onChange={(e) => {
              const input = e.currentTarget;
              setDraft(editGroupDraft(draft, input.value, input.selectionStart));
              mentionPicker.onChange(input);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing || mentionPicker.onKeyDown(e)) return;
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send();
              }
            }}
          />
        </GroupAudioComposer>
      </form>
      </div>

      {draggingPhoto && <div className="photo-drop" aria-hidden="true"><p><ImageIcon /> Soltá la foto acá</p></div>}
      {pastedPhoto && canSendPhotos && (
        <PhotoPreviewDialog {...pastedPhoto} to={`#${info.name}`} onClose={() => setPastedPhoto(null)}
          onSend={(file) => { void sendPhoto(file); inputRef.current?.focus(); }} />
      )}
      {info.photoPilot && viewingPhoto && (
        <GroupPhotoFeed
          groupId={id}
          start={viewingPhoto === "todas" ? null : viewingPhoto}
          myId={me?.user.id}
          blurOf={blurOf}
          onWrite={(userId) => void writePrivately(userId)}
          onReport={setReporting}
          onClose={() => setViewingPhoto(null)}
        />
      )}
      {pollOpen && (
        <CreatePollDialog groupName={info.name} onCreate={createPoll} onClose={() => setPollOpen(false)} />
      )}

      {savingAudio && visibleMessages.some((m) => m.id === savingAudio && m.audio && !m.audio.hidden) && (
        <SaveAudioDialog src={`/api/groups/${id}/messages/${savingAudio}/audio/video`} onClose={() => setSavingAudio(null)} />
      )}
      {inviting && info && <InvitePeopleSheet groupId={id} groupName={info.name} onClose={() => setInviting(false)} onChange={() => {}} />}
      {reporting && (
        <ReportDialog
          userId={reporting.author.id}
          name={reporting.author.name}
          messageId={reporting.id}
          messageKind="group"
          onClose={() => setReporting(null)}
        />
      )}
    </div>
  );
}
