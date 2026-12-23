import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api, type StoriesFeed, type Story, type StoryPerson } from "../../api";
import { useMe } from "../../App";
import { CameraIcon, ChevronRightIcon } from "../../components/Icons";
import { ReportDialog } from "../../components/ReportDialog";
import { SkeletonRows } from "../../components/Skeleton";
import { UserName } from "../../components/UserName";
import { useExplicitBlur } from "../explicit/useExplicitBlur";
import { usePullToRefresh } from "../navigation/pullToRefresh";
import { useTabTransition } from "../navigation/pageTransition";
import { StoriesAppBar } from "./StoriesAppBar";
import { StoryAvatar } from "./StoryAvatar";
import { StoryPeopleSheet } from "./StoryPeopleSheet";
import { StoryPager } from "./StoryPager";
import { agoLabel } from "./storyTime";
import { useMinuteTick } from "./useMinuteTick";

type Pager = { personId: string };
type Reporting = { person: StoryPerson; story: Story };

function mergePeople(current: StoryPerson[], incoming: StoryPerson[]) {
  const byId = new Map(current.map((person) => [person.id, person]));
  for (const person of incoming) {
    const previous = byId.get(person.id);
    if (!previous) {
      byId.set(person.id, person);
      continue;
    }
    const seen = new Set(previous.stories.map((story) => story.id));
    byId.set(person.id, { ...previous, stories: [...previous.stories, ...person.stories.filter((story) => !seen.has(story.id))] });
  }
  return [...byId.values()];
}

export function StoriesFeed() {
  useMinuteTick();
  const navigate = useNavigate();
  const { me } = useMe();
  const enter = useTabTransition();
  const pageRef = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const autoOpened = useRef(false);
  const focusBeforePager = useRef<HTMLElement | null>(null);
  const pagerWasOpen = useRef(false);
  const indexPeopleWasOpen = useRef(false);
  const hide = useExplicitBlur();

  const [people, setPeople] = useState<StoryPerson[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [loadError, setLoadError] = useState("");
  const [moreError, setMoreError] = useState("");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pager, setPager] = useState<Pager | null>(null);
  const [indexPeopleOpen, setIndexPeopleOpen] = useState(false);
  const [reporting, setReporting] = useState<Reporting | null>(null);

  const load = useCallback(async () => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setStatus((current) => current === "ready" ? current : "loading");
    try {
      const data = await api<StoriesFeed>("/stories", { signal: controller.signal });
      if (controller.signal.aborted) return;
      setPeople(data.people);
      setNextCursor(data.nextCursor);
      setLoadError("");
      setMoreError("");
      setStatus("ready");
    } catch (err) {
      if (controller.signal.aborted) return;
      setStatus((current) => current === "ready" ? current : "error");
      setLoadError(err instanceof Error && err.message ? err.message : "No pudimos cargar las historias. Probá de nuevo.");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, []);

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);

  const pull = usePullToRefresh(pageRef, load);

  async function loadMore(): Promise<boolean> {
    if (!nextCursor || loadingMore) return false;
    setLoadingMore(true);
    setMoreError("");
    try {
      const data = await api<StoriesFeed>(`/stories?before=${encodeURIComponent(nextCursor)}`);
      setPeople((current) => mergePeople(current, data.people));
      setNextCursor(data.nextCursor);
      return true;
    } catch (err) {
      setMoreError(err instanceof Error && err.message ? err.message : "No pudimos cargar más historias. Probá de nuevo.");
      return false;
    } finally {
      setLoadingMore(false);
    }
  }

  function rememberFocus() {
    const active = document.activeElement;
    focusBeforePager.current = active instanceof HTMLElement && active !== document.body ? active : null;
  }

  function goCamera() {
    navigate("/historias/nueva", { state: { cameraFrom: "/historias" } });
  }

  function reportStory(person: StoryPerson, story: Story) {
    setReporting({ person, story });
  }

  async function removeStory(story: Story) {
    await api(`/stories/${story.id}`, { method: "DELETE" });
    setPeople((current) => current.flatMap((entry) => {
      const stories = entry.stories.filter((item) => item.id !== story.id);
      return stories.length ? [{ ...entry, stories }] : [];
    }));
  }

  async function reactToStory(story: Story, kind: string | null) {
    await api(`/stories/${story.id}/reaction`, { method: "PUT", json: { kind } });
    setPeople((current) => current.map((entry) => ({
      ...entry,
      stories: entry.stories.map((item) => item.id === story.id ? { ...item, myReaction: kind ?? undefined } : item),
    })));
  }

  const mine = people.find((person) => person.mine);
  const own: StoryPerson | null = mine ?? (me ? {
    id: me.user.id,
    name: me.profile?.displayName || me.user.name,
    age: null,
    photo: me.photos.find((photo) => !photo.isPrivate)?.thumb ?? null,
    mine: true,
    stories: [],
  } : null);
  const indexPeople = own ? [own, ...people.filter((person) => !person.mine)] : people.filter((person) => !person.mine);
  const hasStories = indexPeople.some((person) => person.stories.length > 0);
  const firstWithStories = indexPeople.find((person) => !person.mine && person.stories.length > 0)
    ?? (own && own.stories.length > 0 ? own : null);

  useEffect(() => {
    if (status !== "ready" || autoOpened.current || !firstWithStories) return;
    autoOpened.current = true;
    rememberFocus();
    setPager({ personId: firstWithStories.id });
  }, [status, firstWithStories]);

  // Si se borró la última historia, el visor ya no tiene nada que mostrar: se cierra y el foco vuelve al índice.
  useEffect(() => {
    if (pager && !hasStories) setPager(null);
  }, [pager, hasStories]);

  // Al cerrar el visor, el foco vuelve a donde estaba o a un control visible del índice (nunca queda en el body).
  // Va en layout effect y sin esperar un frame: el índice ya está montado y des-inertado en este commit.
  useLayoutEffect(() => {
    if (pager) {
      pagerWasOpen.current = true;
      return;
    }
    if (!pagerWasOpen.current) return;
    pagerWasOpen.current = false;
    const previous = focusBeforePager.current;
    focusBeforePager.current = null;
    if (previous && previous.isConnected && previous !== document.body && !previous.closest("[inert]")) {
      previous.focus({ preventScroll: true });
      return;
    }
    const fallback = pageRef.current?.querySelector<HTMLElement>(".story-row, .stories-appbar button, .stories-empty .btn");
    fallback?.focus({ preventScroll: true });
  }, [pager]);

  function openPager(person: StoryPerson) {
    if (!person.stories.length) {
      if (person.mine) goCamera();
      return;
    }
    rememberFocus();
    setPager({ personId: person.id });
  }

  const viewerOpen = Boolean(pager && hasStories);

  // El botón Personas queda oculto mientras la hoja está abierta; al cerrarla sin elegir a nadie, el foco vuelve a él.
  useLayoutEffect(() => {
    if (indexPeopleOpen) {
      indexPeopleWasOpen.current = true;
      return;
    }
    if (!indexPeopleWasOpen.current) return;
    indexPeopleWasOpen.current = false;
    if (viewerOpen) return;
    pageRef.current?.querySelector<HTMLElement>('.stories-appbar button[aria-label="Personas"]')?.focus({ preventScroll: true });
  }, [indexPeopleOpen, viewerOpen]);

  return (
    <div ref={pageRef} className={`page stories-page ${enter}`}>
      <StoriesAppBar
        inert={viewerOpen}
        hidePeople={indexPeopleOpen}
        onCamera={goCamera}
        onPeople={() => setIndexPeopleOpen(true)}
      />

      <div className="stories-index" inert={viewerOpen ? true : undefined} aria-hidden={viewerOpen ? true : undefined}>
        {pull}

        {status === "loading" && <SkeletonRows count={3} avatar={44} lines={2} />}

        {status === "error" && (
          <div className="notice notice--error">
            <p>{loadError || "No pudimos cargar las historias. Probá de nuevo."}</p>
            <button type="button" className="btn btn--small" onClick={() => void load()}>Reintentar</button>
          </div>
        )}

        {status === "ready" && loadError && (
          <div className="notice notice--error">
            <p>{loadError}</p>
            <button type="button" className="btn btn--small" onClick={() => void load()}>Reintentar</button>
          </div>
        )}

        {status === "ready" && !loadError && moreError && (
          <div className="notice notice--error">
            <p>{moreError}</p>
            <button type="button" className="btn btn--small" onClick={() => void loadMore()}>Reintentar</button>
          </div>
        )}

        {status === "ready" && !hasStories && (
          <div className="empty stories-empty">
            <CameraIcon />
            <p>Todavía no hay historias. La tuya se ve durante 24 horas y después se borra sola.</p>
            <button type="button" className="btn btn--primary" onClick={goCamera}>
              <CameraIcon /> Sacar una foto
            </button>
          </div>
        )}

        {status === "ready" && hasStories && (
          <div className="stories-list">
            {indexPeople.map((person) => {
              const latest = person.stories[person.stories.length - 1];
              const count = person.stories.length;
              return (
                <button
                  type="button"
                  key={person.id}
                  className="story-row"
                  data-story-person={person.id}
                  onClick={() => openPager(person)}
                >
                  <StoryAvatar person={person} blur={hide({ id: person.id, explicit: person.explicit === true })} />
                  <span className="story-row__who">
                    <span className="story-row__name">{person.mine ? "Tu historia" : <UserName name={person.name} />}</span>
                    <span className="story-row__meta">
                      {count ? `${count} ${count === 1 ? "historia" : "historias"} · ${latest ? agoLabel(latest.createdAt) : ""}` : "Todavía no subiste ninguna"}
                    </span>
                  </span>
                  {person.mine ? <CameraIcon /> : <ChevronRightIcon />}
                </button>
              );
            })}
            {nextCursor && (
              <button type="button" className="btn stories-more" onClick={() => void loadMore()} disabled={loadingMore}>
                {loadingMore ? "Cargando…" : "Ver más historias"}
              </button>
            )}
          </div>
        )}
      </div>

      {viewerOpen && pager && (
        <StoryPager
          people={indexPeople}
          initialPersonId={pager.personId}
          paused={Boolean(reporting)}
          onClose={() => setPager(null)}
          onAdd={goCamera}
          onReport={reportStory}
          onDelete={removeStory}
          onReact={reactToStory}
          onLoadMore={loadMore}
          hasMore={Boolean(nextCursor)}
        />
      )}

      {indexPeopleOpen && !viewerOpen && (
        <StoryPeopleSheet
          people={indexPeople}
          onPick={(person) => {
            setIndexPeopleOpen(false);
            openPager(person);
          }}
          onClose={() => setIndexPeopleOpen(false)}
        />
      )}

      {reporting && (
        <ReportDialog
          userId={reporting.person.id}
          name={reporting.person.name}
          messageId={reporting.story.id}
          messageKind="story"
          onClose={() => setReporting(null)}
        />
      )}
    </div>
  );
}
