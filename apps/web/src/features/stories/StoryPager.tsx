import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
  type UIEvent as ReactUIEvent,
} from "react";
import { useLocation, useNavigate } from "react-router";
import type { Story, StoryPerson } from "../../api";
import { ChevronRightIcon, CloseIcon, FlagIcon, TrashIcon } from "../../components/Icons";
import { UserName } from "../../components/UserName";
import { ExplicitVeil } from "../explicit/ExplicitVeil";
import { useExplicitBlur } from "../explicit/useExplicitBlur";
import { markTabSwipe } from "../navigation/pageTransition";
import { TAB_PATHS } from "../navigation/useTabSwipe";
import { AiChip } from "../photos/AiChip";
import { StoryAvatar } from "./StoryAvatar";

/** Cada foto se ve 10 segundos; la barra de arriba se llena en ese tiempo y pasa sola a la siguiente. */
const STORY_MS = 10_000;
const TAB_SWIPE_DISTANCE = 64;
const TAB_EDGE_GUTTER = 24;

export function agoLabel(iso: string) {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms)) return "";
  const min = Math.max(0, Math.floor(ms / 60_000));
  if (min < 1) return "hace un momento";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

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
  onLoadMore,
  loadingMore = false,
  hasMore = false,
}: {
  people: StoryPerson[];
  initialPersonId?: string;
  /** Se pausa mientras hay una hoja abierta encima (por ejemplo, la de reportar). */
  paused?: boolean;
  onClose: () => void;
  onAdd: () => void;
  onReport: (person: StoryPerson, story: Story) => void;
  onDelete: (story: Story) => Promise<boolean>;
  onLoadMore?: () => void;
  loadingMore?: boolean;
  hasMore?: boolean;
}) {
  const ordered = useMemo(() => orderedWithStories(people), [people]);
  const totalPeople = ordered.length;
  const startPerson = useMemo(() => {
    if (!initialPersonId) return 0;
    const found = ordered.findIndex((person) => person.id === initialPersonId);
    return found >= 0 ? found : 0;
  }, [initialPersonId, ordered]);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const tracks = useRef(new Map<string, HTMLDivElement>());
  const dialogRef = useRef<HTMLDivElement>(null);
  const peopleRef = useRef<HTMLDivElement>(null);
  const peopleCloseRef = useRef<HTMLButtonElement>(null);
  const programmaticPerson = useRef<number | null>(null);
  const programmaticStory = useRef<{ personId: string; index: number } | null>(null);
  const personTimer = useRef<number | undefined>(undefined);
  const storyTimer = useRef<number | undefined>(undefined);
  const tapStart = useRef<{ x: number; y: number; time: number } | null>(null);
  const suppressClick = useRef(false);
  const tabSwipe = useRef<{ x: number; y: number; horizontal: boolean } | null>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const currentTabIndex = TAB_PATHS.indexOf(pathname as (typeof TAB_PATHS)[number]);

  const [personIndex, setPersonIndex] = useState(startPerson);
  const [storyIndex, setStoryIndex] = useState(0);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [holding, setHolding] = useState(false);
  const [pageHidden, setPageHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [deleting, setDeleting] = useState(false);
  const hide = useExplicitBlur();

  const activePerson = personIndex < totalPeople ? ordered[personIndex] ?? null : null;
  const position = activePerson ? Math.min(storyIndex, activePerson.stories.length - 1) : 0;
  const activeStory = activePerson ? activePerson.stories[position] ?? null : null;
  const end = !activePerson;
  const blurred = Boolean(
    activePerson && activeStory && hide({ id: activePerson.id, explicit: activeStory.explicit === true }),
  );
  const needsReveal = Boolean(blurred && activeStory && !revealed.has(activeStory.id));
  const pausedNow = paused || holding || pageHidden || peopleOpen || deleting || needsReveal;

  const own = people.find((person) => person.mine);
  const ownIndex = own ? ordered.findIndex((person) => person.id === own.id) : -1;

  const peopleList = useMemo(() => {
    const mine = people.find((person) => person.mine);
    const others = people.filter((person) => !person.mine && person.stories.length > 0);
    return mine ? [mine, ...others] : others;
  }, [people]);

  function goToPerson(index: number, story = 0) {
    const el = scrollerRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(index, totalPeople));
    const person = target < totalPeople ? ordered[target] : null;
    const nextStory = person ? Math.max(0, Math.min(story, person.stories.length - 1)) : 0;
    setPersonIndex(target);
    setStoryIndex(nextStory);
    programmaticPerson.current = target;
    if (personTimer.current !== undefined) window.clearTimeout(personTimer.current);
    el.scrollTo({ top: target * el.clientHeight, behavior: reducedMotion() ? "auto" : "smooth" });
    personTimer.current = window.setTimeout(() => {
      programmaticPerson.current = null;
    }, 1000);
    if (!person) return;
    const track = tracks.current.get(person.id);
    if (!track) return;
    programmaticStory.current = { personId: person.id, index: nextStory };
    if (storyTimer.current !== undefined) window.clearTimeout(storyTimer.current);
    track.scrollTo({ left: nextStory * track.clientWidth, behavior: reducedMotion() ? "auto" : "smooth" });
    storyTimer.current = window.setTimeout(() => {
      programmaticStory.current = null;
    }, 1000);
  }

  function goToStory(index: number) {
    if (!activePerson) return;
    const target = Math.max(0, Math.min(index, activePerson.stories.length - 1));
    setStoryIndex(target);
    const track = tracks.current.get(activePerson.id);
    if (!track) return;
    programmaticStory.current = { personId: activePerson.id, index: target };
    if (storyTimer.current !== undefined) window.clearTimeout(storyTimer.current);
    track.scrollTo({ left: target * track.clientWidth, behavior: reducedMotion() ? "auto" : "smooth" });
    storyTimer.current = window.setTimeout(() => {
      programmaticStory.current = null;
    }, 1000);
  }

  function nextSlide() {
    if (end) return;
    if (!activePerson || !activeStory) return;
    if (position + 1 < activePerson.stories.length) {
      goToStory(position + 1);
    } else if (personIndex + 1 < totalPeople) {
      goToPerson(personIndex + 1, 0);
    } else {
      goToPerson(totalPeople);
    }
  }

  function prevSlide() {
    if (end) {
      if (totalPeople > 0) {
        const last = ordered[totalPeople - 1];
        goToPerson(totalPeople - 1, last.stories.length - 1);
      }
      return;
    }
    if (!activePerson) return;
    if (position > 0) {
      goToStory(position - 1);
    } else if (personIndex > 0) {
      const previous = ordered[personIndex - 1];
      goToPerson(personIndex - 1, previous.stories.length - 1);
    }
  }

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const target = Math.min(startPerson, totalPeople);
    el.scrollTop = target * el.clientHeight;
    setPersonIndex(target);
    setStoryIndex(0);
    const person = ordered[target];
    if (person) {
      const track = tracks.current.get(person.id);
      if (track) track.scrollLeft = 0;
    }
    dialogRef.current?.focus({ preventScroll: true });
  }, [startPerson]);

  useEffect(() => {
    if (totalPeople === 0) closeRef.current();
  }, [totalPeople]);

  useEffect(() => {
    setPersonIndex((current) => Math.min(current, totalPeople));
  }, [totalPeople]);

  useEffect(() => {
    if (!activePerson) return;
    setStoryIndex((current) => Math.min(current, activePerson.stories.length - 1));
  }, [activePerson]);

  useEffect(() => {
    if (peopleOpen) peopleCloseRef.current?.focus({ preventScroll: true });
    else dialogRef.current?.focus({ preventScroll: true });
  }, [peopleOpen]);

  useEffect(() => {
    const onVisibility = () => setPageHidden(document.hidden);
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  useEffect(() => {
    function onResize() {
      const el = scrollerRef.current;
      if (el) el.scrollTop = personIndex * el.clientHeight;
      const track = activePerson ? tracks.current.get(activePerson.id) : null;
      if (track) track.scrollLeft = storyIndex * track.clientWidth;
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [activePerson, personIndex, storyIndex]);

  useEffect(() => () => {
    if (personTimer.current !== undefined) window.clearTimeout(personTimer.current);
    if (storyTimer.current !== undefined) window.clearTimeout(storyTimer.current);
  }, []);

  function onPersonScroll() {
    const el = scrollerRef.current;
    if (!el) return;
    if (programmaticPerson.current !== null) {
      const targetTop = programmaticPerson.current * el.clientHeight;
      if (Math.abs(el.scrollTop - targetTop) < 2) programmaticPerson.current = null;
      return;
    }
    const index = Math.max(0, Math.min(totalPeople, Math.round(el.scrollTop / el.clientHeight)));
    if (index === personIndex) return;
    setPersonIndex(index);
    programmaticStory.current = null;
    if (index >= totalPeople) return;
    setStoryIndex(0);
    const track = tracks.current.get(ordered[index].id);
    track?.scrollTo({ left: 0, behavior: "auto" });
  }

  function onStoryScroll(person: StoryPerson, event: ReactUIEvent<HTMLDivElement>) {
    const track = event.currentTarget;
    if (!activePerson || person.id !== activePerson.id) return;
    if (!track.clientWidth) return;
    if (programmaticStory.current?.personId === person.id) {
      const targetLeft = programmaticStory.current.index * track.clientWidth;
      if (Math.abs(track.scrollLeft - targetLeft) < 2) programmaticStory.current = null;
      return;
    }
    const index = Math.max(0, Math.min(person.stories.length - 1, Math.round(track.scrollLeft / track.clientWidth)));
    if (index !== storyIndex) setStoryIndex(index);
  }

  function focusables() {
    const root = peopleOpen ? peopleRef.current : dialogRef.current;
    if (!root) return [];
    return Array.from(root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.offsetParent !== null && !element.closest("[inert]"));
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab") {
      const items = focusables();
      if (!items.length) {
        event.preventDefault();
        dialogRef.current?.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }
    if (paused) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (peopleOpen) setPeopleOpen(false);
      else onClose();
      return;
    }
    if (peopleOpen) return;
    if (event.key === "ArrowRight") {
      event.preventDefault();
      nextSlide();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      prevSlide();
    } else if (event.key === "ArrowDown" || event.key === "PageDown") {
      event.preventDefault();
      goToPerson(personIndex + 1, 0);
    } else if (event.key === "ArrowUp" || event.key === "PageUp") {
      event.preventDefault();
      goToPerson(personIndex - 1, 0);
    } else if (event.key === "Home") {
      event.preventDefault();
      goToPerson(0, 0);
    } else if (event.key === "End") {
      event.preventDefault();
      goToPerson(totalPeople);
    }
  }

  function openPerson(person: StoryPerson) {
    setPeopleOpen(false);
    if (!person.stories.length) {
      if (person.mine) onAdd();
      return;
    }
    const index = ordered.findIndex((item) => item.id === person.id);
    if (index >= 0) goToPerson(index, 0);
  }

  async function removeCurrent() {
    if (!activeStory || !activePerson?.mine || deleting) return;
    setDeleting(true);
    try {
      await onDelete(activeStory);
    } finally {
      setDeleting(false);
    }
  }

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    programmaticPerson.current = null;
    programmaticStory.current = null;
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
    if (paused || peopleOpen || currentTabIndex < 0 || event.touches.length !== 1) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("button, a, input, textarea, select, [contenteditable], .explicit-veil")) return;
    const { clientX, clientY } = event.touches[0];
    if (clientX <= TAB_EDGE_GUTTER || clientX >= document.documentElement.clientWidth - TAB_EDGE_GUTTER) return;
    tabSwipe.current = { x: clientX, y: clientY, horizontal: false };
  }

  function onTabSwipeMove(event: ReactTouchEvent<HTMLDivElement>) {
    const from = tabSwipe.current;
    if (!from) return;
    if (event.touches.length !== 1) {
      tabSwipe.current = null;
      return;
    }
    const { clientX, clientY } = event.touches[0];
    const dx = clientX - from.x;
    const dy = clientY - from.y;
    if (!from.horizontal) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx)) {
        tabSwipe.current = null;
        return;
      }
      if (Math.abs(dx) < 10 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      from.horizontal = true;
    }
  }

  function onTabSwipeEnd(event: ReactTouchEvent<HTMLDivElement>) {
    const from = tabSwipe.current;
    tabSwipe.current = null;
    if (!from?.horizontal || paused || currentTabIndex < 0) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    const dx = touch.clientX - from.x;
    const dy = touch.clientY - from.y;
    if (Math.abs(dx) < TAB_SWIPE_DISTANCE || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const step = dx < 0 ? 1 : -1;
    const next = TAB_PATHS[currentTabIndex + step];
    if (!next) return;
    markTabSwipe();
    void navigate(next);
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
    if (activePerson.stories.length <= 1) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    if (x < rect.width / 3) prevSlide();
    else if (x > (rect.width * 2) / 3) nextSlide();
  }

  if (!totalPeople) return null;

  return (
    <div
      ref={dialogRef}
      className="story-pager"
      role="dialog"
      aria-modal="true"
      aria-label="Historias"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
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
            <div
              ref={(element) => {
                if (element) tracks.current.set(person.id, element);
                else tracks.current.delete(person.id);
              }}
              className="story-pager__track"
              onScroll={(event) => onStoryScroll(person, event)}
            >
              {person.stories.map((story, storyPosition) => {
                const hidden = Boolean(hide({ id: person.id, explicit: story.explicit === true }) && !revealed.has(story.id));
                return (
                  <article
                    key={story.id}
                    className={`story-pager__slide${hidden ? " story-pager__slide--hidden" : ""}`}
                    aria-label={slideLabel(person, storyPosition)}
                  >
                    <div className="story-pager__frame">
                      <img className="story-pager__bg" src={story.url} alt="" aria-hidden="true" loading="lazy" decoding="async" draggable={false} />
                      <img
                        className="story-pager__photo"
                        src={story.url}
                        alt={`Historia de ${person.mine ? "tu cuenta" : person.name}`}
                        loading="lazy"
                        decoding="async"
                        draggable={false}
                        onError={(event) => {
                          event.currentTarget.style.visibility = "hidden";
                          const parent = event.currentTarget.parentElement;
                          parent?.classList.add("story-pager__frame--error");
                        }}
                      />
                      {hidden && (
                        <ExplicitVeil
                          onReveal={() => setRevealed((current) => new Set(current).add(story.id))}
                        />
                      )}
                      <p className="story-pager__gone">Esta historia ya no está</p>
                      <AiChip origin={story.ai} className="ai-chip--viewer" />
                      <span className="sr-only">Foto {storyPosition + 1} de {person.stories.length}</span>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        ))}

        <section className="story-pager__end" aria-label="Fin de las historias" inert={!end}>
          <div className="story-pager__end-inner">
            <p className="story-pager__end-title">Eso es todo por ahora</p>
            <p className="story-pager__end-text">Las historias se borran solas a las 24 horas.</p>
            <button type="button" className="btn btn--primary" onClick={onAdd}>Sacar una foto</button>
            <button type="button" className="btn story-pager__end-secondary" onClick={() => setPeopleOpen(true)}>Ver personas</button>
            {hasMore && onLoadMore && (
              <button type="button" className="btn story-pager__end-secondary" onClick={onLoadMore} disabled={loadingMore}>
                {loadingMore ? "Cargando…" : "Ver más historias"}
              </button>
            )}
          </div>
        </section>
      </div>

      <div className="story-pager__shade" aria-hidden="true" />

      <header className="story-pager__chrome">
        {!end && activePerson && activeStory && (
          <div className="story-pager__bars" aria-hidden="true">
            {activePerson.stories.map((story, index) => {
              const state = index < position ? "done" : index === position ? "current" : "future";
              return (
                <span key={story.id} className={`story-pager__bar story-pager__bar--${state}`}>
                  {index === position && (
                    <span
                      key={story.id}
                      className="story-pager__bar-fill"
                      style={{ animationDuration: `${STORY_MS}ms`, animationPlayState: pausedNow ? "paused" : "running" }}
                      onAnimationEnd={nextSlide}
                    />
                  )}
                </span>
              );
            })}
          </div>
        )}

        <div className="story-pager__head">
          {!end && activePerson && (
            <StoryAvatar person={activePerson} blur={blurred} className="story-pager__avatar" />
          )}
          <div className="story-pager__who">
            {end ? (
              <span className="story-pager__name">Historias</span>
            ) : activePerson ? (
              <h2 className="story-pager__name">{activePerson.mine ? "Tu historia" : <UserName name={activePerson.name} />}</h2>
            ) : null}
            {!end && activePerson && activeStory && (
              <span className="story-pager__meta">
                {agoLabel(activeStory.createdAt)} · {position + 1} de {activePerson.stories.length}
              </span>
            )}
          </div>
          <div className="story-pager__actions">
            {!end && activePerson && activeStory && (
              activePerson.mine ? (
                <button
                  type="button"
                  className="iconbtn"
                  aria-label="Borrar esta historia"
                  onClick={() => void removeCurrent()}
                  disabled={deleting}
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
            <button type="button" className="iconbtn" aria-label="Cerrar historias" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </div>
      </header>

      <div className="story-pager__foot">
        <button type="button" className="story-pager__pill" onClick={() => setPeopleOpen(true)}>
          Personas
        </button>
        {!end && ownIndex >= 0 && activePerson && activePerson.id !== own?.id && (
          <button type="button" className="story-pager__pill" onClick={() => goToPerson(ownIndex, 0)}>
            Tu historia
          </button>
        )}
        <span className="story-pager__spacer" />
        <button type="button" className="story-pager__pill story-pager__pill--icon" aria-label="Agregar historia" onClick={onAdd}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
            <circle cx="12" cy="13" r="3.5" />
          </svg>
        </button>
      </div>

      <p className="sr-only" aria-live="polite">
        {activePerson && activeStory ? slideLabel(activePerson, position) : "Eso es todo por ahora"}
      </p>

      {peopleOpen && (
        <div className="sheet-backdrop story-pager__people" onClick={() => setPeopleOpen(false)}>
          <div
            ref={peopleRef}
            className="sheet sheet--list"
            role="dialog"
            aria-modal="true"
            aria-labelledby="story-people-title"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="sheet__head">
              <h2 id="story-people-title">Personas</h2>
              <button ref={peopleCloseRef} type="button" className="iconbtn" aria-label="Cerrar personas" onClick={() => setPeopleOpen(false)}>
                <CloseIcon />
              </button>
            </div>
            <div className="story-people__list">
              {peopleList.map((person) => {
                const latest = person.stories[person.stories.length - 1];
                const count = person.stories.length;
                return (
                  <button type="button" key={person.id} className="story-person" onClick={() => openPerson(person)}>
                    <StoryAvatar person={person} blur={hide({ id: person.id, explicit: person.explicit === true })} />
                    <span className="story-person__who">
                      <span className="story-person__name">{person.mine ? "Tu historia" : <UserName name={person.name} />}</span>
                      <span className="story-person__meta">
                        {count ? `${count} ${count === 1 ? "historia" : "historias"} · ${latest ? agoLabel(latest.createdAt) : ""}` : "Todavía no subiste ninguna"}
                      </span>
                    </span>
                    <ChevronRightIcon />
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
