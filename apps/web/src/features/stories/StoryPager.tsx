import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { Story, StoryPerson } from "../../api";
import { ChevronRightIcon, CloseIcon, FlagIcon, TrashIcon } from "../../components/Icons";
import { UserName } from "../../components/UserName";
import { ExplicitVeil } from "../explicit/ExplicitVeil";
import { useExplicitBlur } from "../explicit/useExplicitBlur";
import { AiChip } from "../photos/AiChip";
import { StoryAvatar } from "./StoryAvatar";

/** Cada foto se ve 10 segundos; la barra de arriba se llena en ese tiempo y pasa sola a la siguiente. */
const STORY_MS = 10_000;

type Slide = { person: StoryPerson; story: Story; position: number; total: number };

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

function flatten(people: StoryPerson[]): Slide[] {
  return people.flatMap((person) =>
    person.stories.map((story, position) => ({ person, story, position, total: person.stories.length })),
  );
}

function slideLabel(slide: Slide) {
  const who = slide.person.mine ? "Tu historia" : slide.person.name;
  const what = slide.person.mine ? "foto" : "historia";
  return `${who}, ${what} ${slide.position + 1} de ${slide.total}`;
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
  const slides = useMemo(() => flatten(ordered), [ordered]);
  const total = slides.length;
  const startIndex = useMemo(() => {
    if (!initialPersonId) return 0;
    const found = slides.findIndex((slide) => slide.person.id === initialPersonId);
    return found >= 0 ? found : 0;
  }, [initialPersonId, slides]);

  const scrollerRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const peopleRef = useRef<HTMLDivElement>(null);
  const peopleCloseRef = useRef<HTMLButtonElement>(null);
  const programmatic = useRef<number | null>(null);
  const scrollTimer = useRef<number | undefined>(undefined);
  const tapStart = useRef<{ x: number; y: number; time: number } | null>(null);
  const suppressClick = useRef(false);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const [active, setActive] = useState(startIndex);
  const [peopleOpen, setPeopleOpen] = useState(false);
  const [chrome, setChrome] = useState(true);
  const [holding, setHolding] = useState(false);
  const [pageHidden, setPageHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const [revealed, setRevealed] = useState<Set<string>>(() => new Set());
  const [deleting, setDeleting] = useState(false);
  const hide = useExplicitBlur();

  const activeSlide = active < total ? slides[active] : null;
  const activePerson = activeSlide?.person;
  const activeStory = activeSlide?.story;
  const end = active >= total;
  const blurred = Boolean(activeStory && hide({ id: activePerson!.id, explicit: activeStory.explicit === true }));
  const needsReveal = Boolean(blurred && activeStory && !revealed.has(activeStory.id));
  const pausedNow = paused || holding || pageHidden || peopleOpen || deleting || needsReveal;

  const own = people.find((person) => person.mine);
  const ownIndex = own ? slides.findIndex((slide) => slide.person.id === own.id) : -1;

  const peopleList = useMemo(() => {
    const mine = people.find((person) => person.mine);
    const others = people.filter((person) => !person.mine && person.stories.length > 0);
    return mine ? [mine, ...others] : others;
  }, [people]);

  function goTo(index: number) {
    const el = scrollerRef.current;
    if (!el) return;
    const target = Math.max(0, Math.min(index, total));
    setActive(target);
    programmatic.current = target;
    if (scrollTimer.current !== undefined) window.clearTimeout(scrollTimer.current);
    el.scrollTo({ top: target * el.clientHeight, behavior: reducedMotion() ? "auto" : "smooth" });
    scrollTimer.current = window.setTimeout(() => {
      if (programmatic.current === target) programmatic.current = null;
    }, 500);
  }

  useLayoutEffect(() => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollTop = startIndex * el.clientHeight;
    setActive(startIndex);
    dialogRef.current?.focus({ preventScroll: true });
  }, [startIndex]);

  useEffect(() => {
    if (total === 0) closeRef.current();
  }, [total]);

  useEffect(() => {
    setActive((current) => Math.min(current, total));
  }, [total]);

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
      if (!el) return;
      el.scrollTop = active * el.clientHeight;
    }
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [active]);

  useEffect(() => () => {
    if (scrollTimer.current !== undefined) window.clearTimeout(scrollTimer.current);
  }, []);

  function onScroll() {
    const el = scrollerRef.current;
    if (!el) return;
    if (programmatic.current !== null) {
      const targetTop = programmatic.current * el.clientHeight;
      if (Math.abs(el.scrollTop - targetTop) < 2) programmatic.current = null;
      return;
    }
    const index = Math.max(0, Math.min(total, Math.round(el.scrollTop / el.clientHeight)));
    if (index !== active) setActive(index);
  }

  function focusables() {
    const root = peopleOpen ? peopleRef.current : dialogRef.current;
    if (!root) return [];
    return Array.from(root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )).filter((element) => element.offsetParent !== null);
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
    if (event.key === "ArrowDown" || event.key === "PageDown") {
      event.preventDefault();
      goTo(active + 1);
    } else if (event.key === "ArrowUp" || event.key === "PageUp") {
      event.preventDefault();
      goTo(active - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      goTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      goTo(total);
    }
  }

  function openPerson(person: StoryPerson) {
    setPeopleOpen(false);
    setChrome(true);
    if (!person.stories.length) {
      if (person.mine) onAdd();
      return;
    }
    const index = slides.findIndex((slide) => slide.person.id === person.id);
    if (index >= 0) goTo(index);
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

  function onStageClick(event: ReactMouseEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest("button, a, .explicit-veil")) return;
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    if (!activeSlide || !activePerson || activePerson.stories.length <= 1) {
      setChrome((visible) => !visible);
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - rect.left;
    if (x < rect.width / 3) goTo(active - 1);
    else if (x > (rect.width * 2) / 3) goTo(active + 1);
    else setChrome((visible) => !visible);
  }

  if (!total) return null;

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
        onScroll={onScroll}
        onClick={onStageClick}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={() => setHolding(false)}
      >
        {slides.map((slide, index) => {
          const hidden = Boolean(hide({ id: slide.person.id, explicit: slide.story.explicit === true }) && !revealed.has(slide.story.id));
          return (
            <section
              key={slide.story.id}
              className={`story-pager__slide${hidden ? " story-pager__slide--hidden" : ""}`}
              aria-label={slideLabel(slide)}
            >
              <div className="story-pager__frame">
                <img className="story-pager__bg" src={slide.story.url} alt="" aria-hidden="true" loading="lazy" decoding="async" draggable={false} />
                <img
                  className="story-pager__photo"
                  src={slide.story.url}
                  alt={`Historia de ${slide.person.mine ? "tu cuenta" : slide.person.name}`}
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
                    onReveal={() => setRevealed((current) => new Set(current).add(slide.story.id))}
                  />
                )}
                <p className="story-pager__gone">Esta historia ya no está</p>
                <AiChip origin={slide.story.ai} className="ai-chip--viewer" />
                <span className="sr-only">Foto {index + 1} de {total}</span>
              </div>
            </section>
          );
        })}

        <section className="story-pager__slide story-pager__end" aria-label="Fin de las historias">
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

      <header className="story-pager__chrome" data-hidden={!chrome}>
        {!end && activePerson && activeSlide && (
          <div className="story-pager__bars" aria-hidden="true">
            {activePerson.stories.map((story, index) => {
              const state = index < activeSlide.position ? "done" : index === activeSlide.position ? "current" : "future";
              return (
                <span key={story.id} className={`story-pager__bar story-pager__bar--${state}`}>
                  {index === activeSlide.position && (
                    <span
                      key={`${story.id}-${active}`}
                      className="story-pager__bar-fill"
                      style={{ animationDuration: `${STORY_MS}ms`, animationPlayState: pausedNow ? "paused" : "running" }}
                      onAnimationEnd={() => goTo(active + 1)}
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
            {!end && activeSlide && (
              <span className="story-pager__meta">
                {agoLabel(activeSlide.story.createdAt)} · {activeSlide.position + 1} de {activeSlide.total}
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

      <div className="story-pager__foot" data-hidden={!chrome}>
        <button type="button" className="story-pager__pill" onClick={() => setPeopleOpen(true)}>
          Personas
        </button>
        {!end && ownIndex >= 0 && activePerson && activePerson.id !== own?.id && (
          <button type="button" className="story-pager__pill" onClick={() => goTo(ownIndex)}>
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
        {activeSlide ? slideLabel(activeSlide) : "Eso es todo por ahora"}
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
