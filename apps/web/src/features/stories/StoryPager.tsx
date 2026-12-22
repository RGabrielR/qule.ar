import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from "react";
import { useLocation, useNavigate } from "react-router";
import type { Story, StoryPerson } from "../../api";
import { CloseIcon, FlagIcon, PauseIcon, PlayIcon, TrashIcon } from "../../components/Icons";
import { UserName } from "../../components/UserName";
import { useDesktop } from "../desktop/useDesktop";
import { ExplicitVeil } from "../explicit/ExplicitVeil";
import { useExplicitBlur } from "../explicit/useExplicitBlur";
import { markTabSwipe } from "../navigation/pageTransition";
import { TAB_PATHS } from "../navigation/useTabSwipe";
import { AiChip } from "../photos/AiChip";
import { StoriesAppBar } from "./StoriesAppBar";
import { StoryActions, StoryActionSheet, type StoryAction } from "./StoryActions";
import { StoryAvatar } from "./StoryAvatar";
import { StoryDeleteDialog } from "./StoryDeleteDialog";
import { StoryFrame } from "./StoryFrame";
import { StoryPeopleSheet } from "./StoryPeopleSheet";
import { agoLabel } from "./storyTime";
import { useMinuteTick } from "./useMinuteTick";

/** Cada foto se ve 10 segundos; la barra de arriba se llena en ese tiempo y pasa sola a la siguiente. */
const STORY_MS = 10_000;
/** Una historia que ya no está se saltea enseguida (la barra corre rápido y también está el botón Siguiente). */
const GONE_MS = 2_500;
const TAB_SWIPE_DISTANCE = 64;
const TAB_EDGE_GUTTER = 24;

function orderedWithStories(people: StoryPerson[]) {
  const others = people.filter((person) => !person.mine && person.stories.length > 0);
  const own = people.find((person) => person.mine && person.stories.length > 0);
  return own ? [...others, own] : others;
}

function slideLabel(person: StoryPerson, position: number) {
  const who = person.mine ? "Tu historia" : person.name;
  const what = person.mine ? "foto" : "historia";
  return `${who}, ${what} ${position + 1} de ${person.stories.length}`;
}

function reducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function StoryPager({
  people,
  initialPersonId,
  paused = false,
  onClose,
  onAdd,
  onReport,
  onDelete,
  onReact,
  onLoadMore,
  hasMore = false,
}: {
  people: StoryPerson[];
  initialPersonId?: string;
  /** Se pausa mientras hay una hoja abierta encima (por ejemplo, la de reportar). */
  paused?: boolean;
  onClose: () => void;
  onAdd: () => void;
  onReport: (person: StoryPerson, story: Story) => void;
  onDelete: (story: Story) => Promise<void>;
  onReact: (story: Story, kind: string | null) => Promise<void>;
  onLoadMore?: () => Promise<boolean>;
  hasMore?: boolean;
}) {
  useMinuteTick();
  const desktop = useDesktop();
  const ordered = useMemo(() => orderedWithStories(people), [people]);
  const totalPeople = ordered.length;
  const startPerson = useMemo(() => {
    if (!initialPersonId) return 0;
    const found = ordered.findIndex((person) => person.id === initialPersonId);
    return found >= 0 ? found : 0;
  }, [initialPersonId, ordered]);

  const viewerRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const appBarRef = useRef<HTMLElement>(null);
  const chromeRef = useRef<HTMLElement>(null);
  const railRef = useRef<HTMLElement>(null);
  const footRef = useRef<HTMLElement>(null);
  const programmaticPerson = useRef<number | null>(null);
  const personTimer = useRef<number | undefined>(undefined);
  const tapStart = useRef<{ x: number; y: number; time: number } | null>(null);
  const suppressClick = useRef(false);
  const tabSwipe = useRef<{
    x: number;
    y: number;
    axis: "x" | "y" | null;
    edge: "first" | "last" | null;
  } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const onAddRef = useRef(onAdd);
  onAddRef.current = onAdd;
  const onDeleteRef = useRef(onDelete);
  onDeleteRef.current = onDelete;
  const pendingMore = useRef<Map<string, Set<string>> | null>(null);
  const focusAfterDelete = useRef(false);
  const peopleWasOpen = useRef(false);
  const reportWasOpen = useRef(paused);
  const navigate = useNavigate();
  const { pathname, search, state: locationState } = useLocation();
  const currentTabIndex = TAB_PATHS.indexOf(pathname as (typeof TAB_PATHS)[number]);

  // Abrir el visor suma un paso al historial con una marca propia: Atrás lo cierra y deja el índice a la vista.
  const [mark] = useState(() => Math.random().toString(36).slice(2));
  const ownEntry = () => (window.history.state?.usr as { storiesViewer?: string } | null)?.storiesViewer === mark;
  const pushed = useRef(false);
  function closeViewer() {
    if (ownEntry()) navigate(-1);
    closeRef.current();
  }
  const closeViewerRef = useRef(closeViewer);
  closeViewerRef.current = closeViewer;

  const [personIndex, setPersonIndex] = useState(startPerson);
  const [storyIndex, setStoryIndex] = useState(0);
  const [peopleOpen, setPeopleOpen] = useState(false);
  /** Reaccionar, responder o ver reacciones: la historia queda fija aunque el feed cambie por atrás. */
  const [action, setAction] = useState<{ kind: StoryAction; person: StoryPerson; story: Story } | null>(null);
  const sheetOpen = peopleOpen || action !== null;
  const [holding, setHolding] = useState(false);
  const [pageHidden, setPageHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [loaded, setLoaded] = useState<Set<string>>(() => new Set());
  const [failed, setFailed] = useState<Set<string>>(() => new Set());
  const [manualPaused, setManualPaused] = useState(false);
  const [focusInControls, setFocusInControls] = useState(false);
  const [restart, setRestart] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<{ story: Story; position: number; total: number } | null>(null);
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState("");
  const hide = useExplicitBlur();

  const activePerson = ordered[personIndex] ?? null;
  const position = activePerson ? Math.min(storyIndex, activePerson.stories.length - 1) : 0;
  const activeStory = activePerson ? activePerson.stories[position] ?? null : null;
  const activeFailed = Boolean(activeStory && failed.has(activeStory.id));
  const atLastSlide = Boolean(
    activePerson
    && activeStory
    && personIndex === totalPeople - 1
    && position === activePerson.stories.length - 1,
  );
  const blurred = Boolean(
    activePerson && activeStory && hide({ id: activePerson.id, explicit: activeStory.explicit === true }),
  );
  const needsReveal = Boolean(blurred && activeStory && !revealed.has(activeStory.id));
  const pausedNow = paused
    || holding
    || pageHidden
    || sheetOpen
    || deleteTarget !== null
    || needsReveal
    || focusInControls
    || manualPaused;

  const peopleList = useMemo(() => {
    const mine = people.find((person) => person.mine);
    const others = people.filter((person) => !person.mine && person.stories.length > 0);
    return mine ? [mine, ...others] : others;
  }, [people]);

  function goToPerson(index: number, story = 0, instant = false) {
    const el = scrollerRef.current;
    if (!el || totalPeople === 0) return;
    const target = Math.max(0, Math.min(index, totalPeople - 1));
    const person = ordered[target];
    const nextStory = person ? Math.max(0, Math.min(story, person.stories.length - 1)) : 0;
    setPersonIndex(target);
    setStoryIndex(nextStory);
    programmaticPerson.current = target;
    if (personTimer.current !== undefined) window.clearTimeout(personTimer.current);
    el.scrollTo({ top: target * el.clientHeight, behavior: instant || reducedMotion() ? "auto" : "smooth" });
    personTimer.current = window.setTimeout(() => {
      programmaticPerson.current = null;
    }, 1000);
  }

  function goToStory(index: number) {
    if (!activePerson) return;
    setStoryIndex(Math.max(0, Math.min(index, activePerson.stories.length - 1)));
  }

  function wrapToFirst() {
    if (totalPeople === 0) return;
    setRestart((value) => value + 1);
    goToPerson(0, 0, true);
  }

  function wrapToLast() {
    if (totalPeople === 0) return;
    const last = ordered[totalPeople - 1];
    setRestart((value) => value + 1);
    goToPerson(totalPeople - 1, last.stories.length - 1, true);
  }

  function wrapToFirstPerson() {
    if (totalPeople === 0) return;
    setRestart((value) => value + 1);
    goToPerson(0, 0, true);
  }

  function wrapToLastPerson() {
    if (totalPeople === 0) return;
    setRestart((value) => value + 1);
    goToPerson(totalPeople - 1, 0, true);
  }

  function nextSlide() {
    if (!activePerson || !activeStory) return;
    if (position + 1 < activePerson.stories.length) {
      goToStory(position + 1);
    } else if (personIndex + 1 < totalPeople) {
      goToPerson(personIndex + 1, 0);
    } else if (hasMore && onLoadMore) {
      // Si hay más páginas, se piden al llegar al final; si no, el recorrido vuelve a empezar.
      if (!moreLoading) void loadMoreFromEnd();
    } else {
      wrapToFirst();
    }
  }

  function prevSlide() {
    if (!activePerson) return;
    if (position > 0) {
      goToStory(position - 1);
    } else if (personIndex > 0) {
      const previous = ordered[personIndex - 1];
      goToPerson(personIndex - 1, previous.stories.length - 1);
    } else {
      wrapToLast();
    }
  }

  function focusViewer() {
    window.requestAnimationFrame(() => {
      if (viewerRef.current?.isConnected) viewerRef.current.focus({ preventScroll: true });
    });
  }

  function goAdd() {
    if (ownEntry()) {
      navigate("/historias/nueva", { replace: true, state: { cameraFrom: "/historias" } });
    } else {
      onAddRef.current();
    }
  }

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(startPerson, totalPeople - 1));
    el.scrollTop = target * el.clientHeight;
    setPersonIndex(target);
    setStoryIndex(0);
    viewerRef.current?.focus({ preventScroll: true });
    // Solo al montar el visor: abrirlo de nuevo lo remonta con su persona inicial.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Una sola vez, aunque React monte dos veces en desarrollo.
    if (!pushed.current) {
      pushed.current = true;
      navigate(`${pathname}${search}`, {
        state: { ...(locationState ?? {}), storiesViewer: mark },
        preventScrollReset: true,
      });
    }
    const back = () => {
      if (!ownEntry()) closeRef.current();
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (totalPeople === 0) closeViewerRef.current();
  }, [totalPeople]);

  useLayoutEffect(() => {
    if (deleteTarget || !focusAfterDelete.current) return;
    focusAfterDelete.current = false;
    viewerRef.current?.focus({ preventScroll: true });
    focusViewer();
  }, [deleteTarget]);

  // Al cerrar una hoja del visor, como Personas (Escape, X, tocando afuera o eligiendo a alguien), el foco vuelve al visor y no al
  // botón del pie: así la barra retoma en la misma foto en vez de quedar pausada por el foco en el chrome.
  useLayoutEffect(() => {
    if (sheetOpen) {
      peopleWasOpen.current = true;
      return;
    }
    if (!peopleWasOpen.current) return;
    peopleWasOpen.current = false;
    viewerRef.current?.focus({ preventScroll: true });
    focusViewer();
  }, [sheetOpen]);

  // Al cerrar (o enviar y cerrar) el diálogo de reportar, el foco vuelve al visor por la misma razón.
  useLayoutEffect(() => {
    const wasOpen = reportWasOpen.current;
    reportWasOpen.current = paused;
    if (paused || !wasOpen) return;
    viewerRef.current?.focus({ preventScroll: true });
    focusViewer();
  }, [paused]);

  useEffect(() => {
    if (totalPeople === 0 || personIndex < totalPeople) return;
    const next = totalPeople - 1;
    setPersonIndex(next);
    setStoryIndex(0);
    const el = scrollerRef.current;
    if (el) el.scrollTop = next * el.clientHeight;
  }, [totalPeople, personIndex]);

  useEffect(() => {
    if (!activePerson) return;
    setStoryIndex((current) => Math.min(current, activePerson.stories.length - 1));
  }, [activePerson]);

  // Si se borra la última foto de la persona o cambia la cantidad, siempre quedamos en una foto que existe.
  useEffect(() => {
    if (!activePerson) return;
    if (storyIndex <= activePerson.stories.length - 1) return;
    setStoryIndex(Math.max(0, activePerson.stories.length - 1));
  }, [activePerson, storyIndex]);

  useEffect(() => {
    const onVisibility = () => setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    function onResize() {
      const el = scrollerRef.current;
      if (el) el.scrollTop = personIndex * el.clientHeight;
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [personIndex]);

  useEffect(() => () => {
    if (personTimer.current !== undefined) window.clearTimeout(personTimer.current);
  }, []);

  // El avance se pausa mientras el foco está en la barra de arriba, el encabezado de la foto o el riel.
  useEffect(() => {
    const update = () => {
      const active = document.activeElement;
      const inside = Boolean(active && (
        appBarRef.current?.contains(active)
        || chromeRef.current?.contains(active)
        || railRef.current?.contains(active)
        || footRef.current?.contains(active)
      ));
      setFocusInControls(inside);
    };
    let scheduled = false;
    const schedule = () => {
      if (scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        update();
      });
    };
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", schedule);
    update();
    return () => {
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", schedule);
    };
  }, []);

  function onPersonScroll() {
    const el = scrollerRef.current;
    if (!el) return;
    if (programmaticPerson.current !== null) {
      const targetTop = programmaticPerson.current * el.clientHeight;
      if (Math.abs(el.scrollTop - targetTop) < 2) programmaticPerson.current = null;
      return;
    }
    const index = Math.max(0, Math.min(totalPeople - 1, Math.round(el.scrollTop / el.clientHeight)));
    if (index === personIndex) return;
    setPersonIndex(index);
    setStoryIndex(0);
  }

  // Teclado: flechas, Home/End, Escape y barra espaciadora para pausar/reanudar. Se escucha en window para que
  // funcione aunque el foco haya quedado en el cuerpo después de tocar la foto; con un diálogo modal abierto no corre.
  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => {});
  keyHandler.current = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("dialog, input, textarea, select, [contenteditable='true']")) return;
    if (event.key === "Escape") {
      if (sheetOpen || deleteTarget) return;
      event.preventDefault();
      closeViewerRef.current();
      return;
    }
    if (!totalPeople) return;
    if (event.repeat) return;
    if (event.key === " " || event.key === "Spacebar") {
      if (target?.closest("button, a, [role='button'], [role='link']")) return;
      event.preventDefault();
      togglePause();
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      nextSlide();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      prevSlide();
    } else if (event.key === "ArrowDown" || event.key === "PageDown") {
      event.preventDefault();
      if (personIndex + 1 < totalPeople) goToPerson(personIndex + 1, 0);
      else wrapToFirstPerson();
    } else if (event.key === "ArrowUp" || event.key === "PageUp") {
      event.preventDefault();
      if (personIndex > 0) goToPerson(personIndex - 1, 0);
      else wrapToLastPerson();
    } else if (event.key === "Home") {
      event.preventDefault();
      goToPerson(0, 0, true);
    } else if (event.key === "End") {
      event.preventDefault();
      const last = ordered[totalPeople - 1];
      goToPerson(totalPeople - 1, last.stories.length - 1, true);
    }
  };

  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);

  function openPerson(person: StoryPerson) {
    setPeopleOpen(false);
    if (!person.stories.length) {
      if (person.mine) goAdd();
      return;
    }
    const index = ordered.findIndex((item) => item.id === person.id);
    if (index >= 0) goToPerson(index, 0);
    focusViewer();
  }

  function togglePause() {
    setManualPaused((value) => !value);
    // El foco en el chrome pausa el avance: al usar el botón, vuelve al visor para que mande el estado del botón.
    focusViewer();
  }

  function markLoaded(id: string) {
    setLoaded((current) => (current.has(id) ? current : new Set(current).add(id)));
  }

  function markFailed(id: string) {
    setFailed((current) => (current.has(id) ? current : new Set(current).add(id)));
  }

  function openDelete() {
    if (!activeStory || !activePerson?.mine || activeFailed) return;
    setDeleteTarget({ story: activeStory, position: position + 1, total: activePerson.stories.length });
  }

  async function loadMoreFromEnd() {
    if (!onLoadMore || !hasMore || moreLoading) return;
    setMoreLoading(true);
    setMoreError("");
    const before = new Map(ordered.map((person) => [person.id, new Set(person.stories.map((story) => story.id))]));
    pendingMore.current = before;
    const ok = await onLoadMore();
    if (!ok) {
      pendingMore.current = null;
      setMoreLoading(false);
      setMoreError("No pudimos cargar más historias. Probá de nuevo.");
      return;
    }
    setMoreLoading(false);
    // Si la respuesta no sumó a nadie (o la lista no cambió), no dejamos el pendiente colgado: el recorrido sigue.
    window.setTimeout(() => {
      if (pendingMore.current === before) {
        pendingMore.current = null;
        focusViewer();
        wrapToFirst();
      }
    }, 500);
  }

  // Al llegar personas nuevas desde el final, llevar el scroll y el foco a la primera historia nueva.
  // Se espera a que la lista cambie de verdad: el render de "Cargando…" también recrea `ordered` sin sumar a nadie.
  useEffect(() => {
    const before = pendingMore.current;
    if (!before) return;
    for (let pi = 0; pi < ordered.length; pi += 1) {
      const person = ordered[pi];
      const seen = before.get(person.id);
      if (!seen) {
        if (person.stories.length) {
          pendingMore.current = null;
          goToPerson(pi, 0);
          viewerRef.current?.focus({ preventScroll: true });
          return;
        }
        continue;
      }
      const fresh = person.stories.findIndex((story) => !seen.has(story.id));
      if (fresh >= 0) {
        pendingMore.current = null;
        goToPerson(pi, fresh);
        viewerRef.current?.focus({ preventScroll: true });
        return;
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ordered]);

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a, .explicit-veil")) return;
    programmaticPerson.current = null;
    setHolding(true);
    tapStart.current = { x: event.clientX, y: event.clientY, time: Date.now() };
    suppressClick.current = false;
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const start = tapStart.current;
    if (!start) return;
    if (Math.abs(event.clientX - start.x) > 10 || Math.abs(event.clientY - start.y) > 10) {
      suppressClick.current = true;
    }
  }

  function onPointerUp() {
    setHolding(false);
    const start = tapStart.current;
    if (start && Date.now() - start.time > 400) suppressClick.current = true;
    tapStart.current = null;
  }

  function onPointerCancel() {
    setHolding(false);
    tapStart.current = null;
    suppressClick.current = true;
  }

  function onTabSwipeStart(event: ReactTouchEvent<HTMLDivElement>) {
    if (paused || sheetOpen || deleteTarget || currentTabIndex < 0 || event.touches.length !== 1) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("button, a, input, textarea, select, [contenteditable], .explicit-veil")) return;
    const { clientX, clientY } = event.touches[0];
    if (clientX <= TAB_EDGE_GUTTER || clientX >= document.documentElement.clientWidth - TAB_EDGE_GUTTER) return;
    let edge: "first" | "last" | null = null;
    if (totalPeople > 1) {
      if (personIndex === 0) edge = "first";
      else if (personIndex === totalPeople - 1) edge = "last";
    }
    tabSwipe.current = { x: clientX, y: clientY, axis: null, edge };
  }

  function onTabSwipeMove(event: ReactTouchEvent<HTMLDivElement>) {
    const from = tabSwipe.current;
    if (!from) return;
    if (event.touches.length !== 1) {
      tabSwipe.current = null;
      return;
    }
    if (from.axis) return;
    const { clientX, clientY } = event.touches[0];
    const dx = clientX - from.x;
    const dy = clientY - from.y;
    if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
      from.axis = "y";
      return;
    }
    if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    from.axis = "x";
  }

  function onTabSwipeEnd(event: ReactTouchEvent<HTMLDivElement>) {
    const from = tabSwipe.current;
    tabSwipe.current = null;
    if (!from || paused || sheetOpen || deleteTarget) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - from.x;
    const dy = touch.clientY - from.y;
    // En los bordes del recorrido, el swipe vertical da la vuelta en vez de quedarse frenado.
    if (from.axis === "y" || Math.abs(dy) > Math.abs(dx)) {
      if (!from.edge || Math.abs(dy) < TAB_SWIPE_DISTANCE || Math.abs(dy) < Math.abs(dx) * 1.5) return;
      if (dy < 0 && from.edge === "last" && personIndex === totalPeople - 1) wrapToFirstPerson();
      else if (dy > 0 && from.edge === "first" && personIndex === 0) wrapToLastPerson();
      return;
    }
    if (currentTabIndex < 0) return;
    if (Math.abs(dx) < TAB_SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const step = dx < 0 ? 1 : -1;
    const next = TAB_PATHS[currentTabIndex + step];
    if (!next) return;
    markTabSwipe();
    // Si el visor ya había sumado su propia entrada, se reemplaza: el gesto no deja pasos de historial de más.
    if (ownEntry()) void navigate(next, { replace: true });
    else void navigate(next);
  }

  function onTabSwipeCancel() {
    tabSwipe.current = null;
  }

  function onStageClick(event: ReactMouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a, .explicit-veil")) return;
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (!activePerson || !activeStory) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    if (x < rect.width / 3) prevSlide();
    else if (x > (rect.width * 2) / 3) nextSlide();
  }

  if (!totalPeople) return null;

  const barDuration = activeFailed ? GONE_MS : STORY_MS;
  const activeStoryId = activeStory?.id;

  return (
    <div
      ref={viewerRef}
      className="story-pager"
      role="region"
      aria-label="Historias"
      tabIndex={-1}
    >
      <StoriesAppBar
        headerRef={appBarRef}
        hidePeople={peopleOpen}
        onCamera={goAdd}
        onPeople={() => setPeopleOpen(true)}
      />
      <div className="story-pager__body">
      {desktop && (
        <aside ref={railRef} className="story-pager__rail" aria-label="Personas">
          <h2 className="story-pager__rail-title">Personas</h2>
          <div className="story-pager__rail-list">
            {peopleList.map((person) => {
              const latest = person.stories[person.stories.length - 1];
              const count = person.stories.length;
              return (
                <button
                  type="button"
                  key={person.id}
                  className="story-rail-person"
                  aria-current={activePerson?.id === person.id ? "true" : undefined}
                  onClick={() => openPerson(person)}
                >
                  <StoryAvatar person={person} blur={hide({ id: person.id, explicit: person.explicit === true })} />
                  <span className="story-person__who">
                    <span className="story-person__name">{person.mine ? "Tu historia" : <UserName name={person.name} />}</span>
                    <span className="story-person__meta">
                      {count ? `${count} ${count === 1 ? "historia" : "historias"} · ${latest ? agoLabel(latest.createdAt) : ""}` : "Todavía no subiste ninguna"}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </aside>
      )}

      <div className="story-pager__main">
        <div className="story-pager__shell">
          <div
            ref={scrollerRef}
            className="story-pager__scroll"
            onScroll={onPersonScroll}
            onClick={onStageClick}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerCancel}
            onPointerLeave={() => setHolding(false)}
            onTouchStart={onTabSwipeStart}
            onTouchMove={onTabSwipeMove}
            onTouchEnd={onTabSwipeEnd}
            onTouchCancel={onTabSwipeCancel}
          >
            {ordered.map((person, personPosition) => (
              <div
                key={person.id}
                className="story-pager__person"
                data-active={personPosition === personIndex ? "true" : undefined}
                aria-label={person.mine ? "Tu historia" : `Historias de ${person.name}`}
                inert={personPosition !== personIndex}
              >
                <div className="story-pager__track">
                  {person.stories.map((story, storyPosition) => {
                    const hidden = Boolean(hide({ id: person.id, explicit: story.explicit === true }) && !revealed.has(story.id));
                    const storyFailed = failed.has(story.id);
                    const isActive = personPosition === personIndex && storyPosition === position;
                    // Solo se piden las fotos cercanas: la actual, sus vecinas y la primera de la persona anterior y la
                    // siguiente. Las que ya cargaron quedan.
                    const near = personPosition === personIndex
                      ? Math.abs(storyPosition - position) <= 1
                      : Math.abs(personPosition - personIndex) === 1 && storyPosition === 0;
                    const showPhoto = near || loaded.has(story.id);
                    const showLoader = isActive && !loaded.has(story.id) && !storyFailed;
                    return (
                      <article
                        key={story.id}
                        className={`story-pager__slide${hidden ? " story-pager__slide--hidden" : ""}`}
                        data-active={isActive ? "true" : undefined}
                        aria-label={slideLabel(person, storyPosition)}
                        inert={!isActive}
                      >
                        <StoryFrame fit="contain" className="story-pager__frame">
                          {showPhoto && <img
                            className="story-pager__photo"
                            src={story.url}
                            alt={`Historia de ${person.mine ? "tu cuenta" : person.name}`}
                            loading={isActive ? "eager" : "lazy"}
                            decoding="async"
                            draggable={false}
                            onLoad={() => markLoaded(story.id)}
                            onError={() => markFailed(story.id)}
                            ref={(element) => {
                              if (!element?.complete) return;
                              if (element.naturalWidth > 0) markLoaded(story.id);
                              else markFailed(story.id);
                            }}
                          />}
                          {showLoader && <span className="story-pager__loader" aria-hidden="true" />}
                          {hidden && !storyFailed && (
                            <ExplicitVeil
                              onReveal={() => setRevealed((current) => new Set(current).add(story.id))}
                            />
                          )}
                          {storyFailed && (
                            <div className="story-pager__gone">
                              <p role="status">Esta historia ya no está</p>
                              <button type="button" className="btn btn--small story-pager__gone-next" onClick={nextSlide}>
                                Siguiente
                              </button>
                            </div>
                          )}
                          {!storyFailed && <AiChip origin={story.ai} className="ai-chip--story" />}
                          <span className="sr-only">Foto {storyPosition + 1} de {person.stories.length}</span>
                        </StoryFrame>
                      </article>
                    );
                  })}
                </div>
              </div>
            ))}

          </div>

          <div className="story-pager__shade" aria-hidden="true" />

          <header ref={chromeRef} className="story-pager__chrome">
            {activePerson && activeStory && (
              <div className="story-pager__bars" aria-hidden="true">
                {activePerson.stories.map((story, index) => {
                  const state = index < position ? "done" : index === position ? "current" : "future";
                  const ready = loaded.has(story.id) || failed.has(story.id);
                  return (
                    <span key={story.id} className={`story-pager__bar story-pager__bar--${state}`}>
                      {index === position && ready && (
                        <span
                          key={`${activeStoryId}-${restart}`}
                          className="story-pager__bar-fill"
                          style={{
                            animationDuration: `${barDuration}ms`,
                            animationPlayState: pausedNow ? "paused" : "running",
                          }}
                          onAnimationEnd={(event) => {
                            if (event.animationName !== "story-bar-fill") return;
                            nextSlide();
                          }}
                        />
                      )}
                    </span>
                  );
                })}
              </div>
            )}

            <div className="story-pager__head">
              {activePerson && (
                <StoryAvatar person={activePerson} blur={blurred} className="story-pager__avatar" />
              )}
              <div className="story-pager__who">
                {activePerson ? (
                  <h2 className="story-pager__name">{activePerson.mine ? "Tu historia" : <UserName name={activePerson.name} />}</h2>
                ) : null}
                {activePerson && activeStory && (
                  <span className="story-pager__meta">
                    {agoLabel(activeStory.createdAt)} · {position + 1} de {activePerson.stories.length}
                  </span>
                )}
              </div>
              <div className="story-pager__actions">
                {activePerson && activeStory && !activeFailed && (
                  activePerson.mine ? (
                    <button
                      type="button"
                      className="iconbtn"
                      aria-label="Borrar esta historia"
                      onClick={openDelete}
                    >
                      <TrashIcon />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="iconbtn"
                      aria-label="Reportar esta historia"
                      onClick={() => onReport(activePerson, activeStory)}
                    >
                      <FlagIcon />
                    </button>
                  )
                )}
                {activeStory && (
                  <button
                    type="button"
                    className="iconbtn"
                    aria-label={manualPaused ? "Reanudar historias" : "Pausar historias"}
                    aria-pressed={manualPaused}
                    onClick={togglePause}
                  >
                    {manualPaused ? <PlayIcon /> : <PauseIcon />}
                  </button>
                )}
                <button type="button" className="iconbtn" aria-label="Cerrar historias" onClick={closeViewer}>
                  <CloseIcon />
                </button>
              </div>
            </div>
          </header>

          {activePerson && activeStory && !activeFailed && (
            <footer ref={footRef} className="story-pager__foot">
              <StoryActions
                person={activePerson}
                story={activeStory}
                onOpen={(kind) => setAction({ kind, person: activePerson, story: activeStory })}
              />
            </footer>
          )}

          {atLastSlide && (moreLoading || moreError) && (
            <div className="story-pager__more">
              {moreError ? (
                <>
                  <p role="alert">No pudimos cargar más historias. Probá de nuevo.</p>
                  <div className="story-pager__more-actions">
                    <button
                      type="button"
                      className="btn btn--small story-pager__more-btn"
                      onClick={() => void loadMoreFromEnd()}
                    >
                      Reintentar
                    </button>
                    <button
                      type="button"
                      className="btn btn--small story-pager__more-btn"
                      onClick={wrapToFirst}
                    >
                      Ir al inicio
                    </button>
                  </div>
                </>
              ) : (
                <p role="status">Cargando más historias…</p>
              )}
            </div>
          )}
        </div>
      </div>
      </div>

      <p className="sr-only" aria-live="polite">
        {activePerson && activeStory ? slideLabel(activePerson, position) : ""}
      </p>

      {peopleOpen && (
        <StoryPeopleSheet
          people={peopleList}
          activeId={activePerson?.id}
          onPick={openPerson}
          onClose={() => setPeopleOpen(false)}
        />
      )}

      {action && (
        <StoryActionSheet
          action={action.kind}
          person={action.person}
          story={action.story}
          onReact={onReact}
          onClose={() => setAction(null)}
        />
      )}

      {deleteTarget && (
        <StoryDeleteDialog
          position={deleteTarget.position}
          total={deleteTarget.total}
          onDelete={() => onDeleteRef.current(deleteTarget.story)}
          onClose={() => {
            // También al cancelar: el foco vuelve al visor y la barra retoma si la foto sigue ahí.
            focusAfterDelete.current = true;
            setDeleteTarget(null);
          }}
        />
      )}
    </div>
  );
}
