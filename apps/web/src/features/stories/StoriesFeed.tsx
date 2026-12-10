import { useCallback, useEffect, useRef, useState } from "react";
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
import { StoryAvatar } from "./StoryAvatar";
import { agoLabel, StoryPager } from "./StoryPager";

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
  const navigate = useNavigate();
  const { me } = useMe();
  const enter = useTabTransition();
  const pageRef = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const autoOpened = useRef(false);
  const hide = useExplicitBlur();

  const [people, setPeople] = useState<StoryPerson[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [pager, setPager] = useState<Pager | null>(null);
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
      setError("");
      setStatus("ready");
    } catch (err) {
      if (controller.signal.aborted) return;
      setStatus((current) => current === "ready" ? current : "error");
      setError(err instanceof Error && err.message ? err.message : "No pudimos cargar las historias. Probá de nuevo.");
    } finally {
      if (request.current === controller) request.current = null;
    }
  }, []);

  useEffect(() => {
    void load();
    return () => request.current?.abort();
  }, [load]);

  const pull = usePullToRefresh(pageRef, load);

  async function loadMore() {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await api<StoriesFeed>(`/stories?before=${encodeURIComponent(nextCursor)}`);
      setPeople((current) => mergePeople(current, data.people));
      setNextCursor(data.nextCursor);
      setError("");
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "No pudimos cargar más historias. Probá de nuevo.");
    } finally {
      setLoadingMore(false);
    }
  }

  function goCamera() {
    navigate("/historias/nueva", { state: { cameraFrom: "/historias" } });
  }

  function reportStory(person: StoryPerson, story: Story) {
    setReporting({ person, story });
  }

  async function removeStory(story: Story) {
    if (!confirm("¿Borrar esta historia? No se puede deshacer.")) return false;
    try {
      await api(`/stories/${story.id}`, { method: "DELETE" });
      setPeople((current) => current.flatMap((entry) => {
        const stories = entry.stories.filter((item) => item.id !== story.id);
        return stories.length ? [{ ...entry, stories }] : [];
      }));
      return true;
    } catch (err) {
      alert(err instanceof Error && err.message ? err.message : "No pudimos borrar la historia. Probá de nuevo.");
      return false;
    }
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
    setPager({ personId: firstWithStories.id });
  }, [status, firstWithStories]);

  function openPager(person: StoryPerson) {
    if (!person.stories.length) {
      if (person.mine) goCamera();
      return;
    }
    setPager({ personId: person.id });
  }

  return (
    <div ref={pageRef} className={`page stories-page ${enter}`}>
      <header className="topbar">
        <h1 className="topbar__title">Historias</h1>
        <div className="topbar__actions">
          <button type="button" className="btn btn--small btn--primary" onClick={goCamera}>
            <CameraIcon /> Agregar
          </button>
        </div>
      </header>

      {pull}

      {status === "loading" && <SkeletonRows count={3} avatar={44} lines={2} />}

      {status === "error" && (
        <div className="notice notice--error">
          <p>{error}</p>
          <button type="button" className="btn btn--small" onClick={() => void load()}>Reintentar</button>
        </div>
      )}

      {status === "ready" && error && (
        <div className="notice notice--error">
          <p>{error}</p>
          {nextCursor && <button type="button" className="btn btn--small" onClick={() => void loadMore()}>Reintentar</button>}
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
              <button type="button" key={person.id} className="story-row" onClick={() => openPager(person)}>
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

      {pager && hasStories && (
        <StoryPager
          people={indexPeople}
          initialPersonId={pager.personId}
          paused={Boolean(reporting)}
          onClose={() => setPager(null)}
          onAdd={goCamera}
          onReport={reportStory}
          onDelete={removeStory}
          onLoadMore={() => void loadMore()}
          loadingMore={loadingMore}
          hasMore={Boolean(nextCursor)}
        />
      )}

      {reporting && (
        <div className="story-report-layer">
          <ReportDialog
            userId={reporting.person.id}
            name={reporting.person.name}
            messageId={reporting.story.id}
            messageKind="story"
            onClose={() => setReporting(null)}
          />
        </div>
      )}
    </div>
  );
}
