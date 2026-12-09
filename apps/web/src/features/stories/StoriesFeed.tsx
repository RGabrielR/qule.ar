import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api, type Media, type StoriesFeed, type Story, type StoryPerson } from "../../api";
import { useMe } from "../../App";
import { AlbumViewer, untilLabel } from "../../components/AlbumViewer";
import { CameraIcon } from "../../components/Icons";
import { ReportDialog } from "../../components/ReportDialog";
import { SkeletonRows } from "../../components/Skeleton";
import { UserName } from "../../components/UserName";
import { useExplicitBlur } from "../explicit/useExplicitBlur";
import { ExplicitTileMark } from "../explicit/ExplicitVeil";
import { usePullToRefresh } from "../navigation/pullToRefresh";
import { useTabTransition } from "../navigation/pageTransition";
import { AiChip } from "../photos/AiChip";

type Viewer = { personId: string; start: number };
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

function Avatar({ person, blur }: { person: StoryPerson; blur: boolean }) {
  return (
    <span className={`story-avatar${blur ? " story-avatar--blur" : ""}`} aria-hidden="true">
      {person.photo ? <img src={person.photo} alt="" loading="lazy" draggable={false} /> : person.name.slice(0, 1).toUpperCase()}
    </span>
  );
}

function StoryCard({ person, hide, onOpen, onAdd }: {
  person: StoryPerson;
  hide: (person: { id: string; explicit?: boolean }) => boolean;
  onOpen: (index: number) => void;
  onAdd?: () => void;
}) {
  const latest = person.stories[person.stories.length - 1];
  return (
    <section className={`story-card${person.mine ? " story-card--mine" : ""}`} aria-labelledby={`story-name-${person.id}`}>
      <header className="story-card__head">
        <Avatar person={person} blur={hide({ id: person.id, explicit: person.explicit === true })} />
        <div className="story-card__who">
          <h2 className="story-card__name" id={`story-name-${person.id}`}>
            {person.mine ? "Tu historia" : <UserName name={person.name} />}
          </h2>
          <p className="story-card__sub">
            {person.mine ? "Se ve durante 24 horas" : latest ? `Vence en ${untilLabel(latest.expiresAt)}` : "Sin fotos por ahora"}
          </p>
        </div>
        {onAdd && person.stories.length > 0 && (
          <button type="button" className="iconbtn story-card__add" onClick={onAdd} aria-label="Agregar otra historia">
            <CameraIcon />
          </button>
        )}
      </header>
      <div className={`story-card__grid${person.stories.length === 0 ? " story-card__grid--empty" : ""}`}>
        {person.stories.map((story, index) => {
          const hidden = hide({ id: person.id, explicit: story.explicit === true });
          return (
            <button
              type="button"
              key={story.id}
              className={`story-thumb${hidden ? " story-thumb--hidden" : ""}`}
              onClick={() => onOpen(index)}
              aria-label={`Ver la historia de ${person.mine ? "tu cuenta" : person.name}, ${index + 1} de ${person.stories.length}${hidden ? ", foto tapada" : ""}`}
            >
              <img src={story.thumb} alt="" loading="lazy" draggable={false} />
              {hidden && <ExplicitTileMark />}
              <AiChip origin={story.ai} compact />
            </button>
          );
        })}
        {onAdd && person.stories.length === 0 && (
          <button type="button" className="story-card__empty-add" onClick={onAdd}>
            <CameraIcon />
            <span>Sacar la primera foto</span>
          </button>
        )}
      </div>
    </section>
  );
}

export function StoriesFeed() {
  const navigate = useNavigate();
  const { me } = useMe();
  const enter = useTabTransition();
  const pageRef = useRef<HTMLDivElement>(null);
  const request = useRef<AbortController | null>(null);
  const hide = useExplicitBlur();

  const [people, setPeople] = useState<StoryPerson[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [error, setError] = useState("");
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [viewer, setViewer] = useState<Viewer | null>(null);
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
    // El visor queda debajo de la hoja de reporte; se cierra para que el diálogo se vea.
    setViewer(null);
    setReporting({ person, story });
  }

  async function removeStory(person: StoryPerson, story: Story) {
    if (!confirm("¿Borrar esta historia? No se puede deshacer.")) return;
    try {
      await api(`/stories/${story.id}`, { method: "DELETE" });
      setPeople((current) => current.flatMap((entry) => {
        if (entry.id !== person.id) return [entry];
        const stories = entry.stories.filter((item) => item.id !== story.id);
        return stories.length ? [{ ...entry, stories }] : [];
      }));
    } catch (err) {
      alert(err instanceof Error && err.message ? err.message : "No pudimos borrar la historia. Probá de nuevo.");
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
  const cards = own ? [own, ...people.filter((person) => !person.mine)] : people;
  const hasStories = people.some((person) => person.stories.length > 0);
  const viewerPerson = viewer ? cards.find((person) => person.id === viewer.personId && person.stories.length > 0) : null;

  useEffect(() => {
    if (viewer && !viewerPerson) setViewer(null);
  }, [viewer, viewerPerson]);

  const viewerItems: Media[] = viewerPerson?.stories.map((story) => ({
    url: story.url,
    kind: "photo",
    thumb: story.thumb,
    seconds: null,
    ai: story.ai,
  })) ?? [];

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
          {cards.map((person) => (
            <StoryCard
              key={person.id}
              person={person}
              hide={(story) => hide({ id: person.id, explicit: story.explicit === true })}
              onOpen={(start) => setViewer({ personId: person.id, start })}
              onAdd={person.mine ? goCamera : undefined}
            />
          ))}
          {nextCursor && (
            <button type="button" className="btn stories-more" onClick={() => void loadMore()} disabled={loadingMore}>
              {loadingMore ? "Cargando…" : "Ver más historias"}
            </button>
          )}
        </div>
      )}

      {viewer && viewerPerson && (
        <AlbumViewer
          key={`${viewerPerson.id}-${viewer.start}`}
          items={viewerItems}
          start={viewer.start}
          title="Historia"
          ownerName={viewerPerson.mine ? undefined : viewerPerson.name}
          onClose={() => setViewer(null)}
          onDelete={viewerPerson.mine ? (index) => {
            const story = viewerPerson.stories[index];
            if (story) void removeStory(viewerPerson, story);
          } : undefined}
          onReport={viewerPerson.mine ? undefined : (index) => {
            const story = viewerPerson.stories[index];
            if (story) reportStory(viewerPerson, story);
          }}
          blurred={(index) => {
            const story = viewerPerson.stories[index];
            return Boolean(story?.explicit && hide({ id: viewerPerson.id, explicit: true }));
          }}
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
