import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { api, type Story, type StoryPerson, type StoryReactor } from "../../api";
import { CloseIcon, ReactIcon, ReplyIcon } from "../../components/Icons";
import { ModalSheet } from "../../components/ModalSheet";
import { ReactionIcon, ReactionPicker } from "../../components/Reactions";
import { UserName } from "../../components/UserName";
import { reactionLabel } from "../../reactions";
import { useExplicitBlur } from "../explicit/useExplicitBlur";
import { newMessageKey } from "../messages/outbox";
import { StoryAvatar } from "./StoryAvatar";

export type StoryAction = "react" | "reply" | "reactions";

const messageOf = (err: unknown, fallback: string) => err instanceof Error && err.message ? err.message : fallback;

/** Pie del visor: reaccionar y responder en las historias ajenas, ver las reacciones en las propias. */
export function StoryActions({ person, story, onOpen }: {
  person: StoryPerson;
  story: Story;
  onOpen: (action: StoryAction) => void;
}) {
  if (person.mine) {
    const count = story.reactions ?? 0;
    if (!count) return null;
    return (
      <button type="button" className="btn story-pager__foot-btn" onClick={() => onOpen("reactions")}>
        <ReactIcon /> {count} {count === 1 ? "reacción" : "reacciones"}
      </button>
    );
  }
  return (
    <>
      <button type="button" className="btn story-pager__foot-btn story-pager__foot-reply" onClick={() => onOpen("reply")}>
        <ReplyIcon /> Responder en privado
      </button>
      <button
        type="button"
        className="iconbtn story-pager__foot-react"
        aria-label={story.myReaction ? `Tu reacción: ${reactionLabel(story.myReaction)}. Cambiarla` : "Reaccionar a esta historia"}
        onClick={() => onOpen("react")}
      >
        {story.myReaction ? <ReactionIcon kind={story.myReaction} size={26} /> : <ReactIcon />}
      </button>
    </>
  );
}

/** La hoja de la acción elegida. El visor queda en pausa mientras está abierta. */
export function StoryActionSheet({ action, person, story, onReact, onClose }: {
  action: StoryAction;
  person: StoryPerson;
  story: Story;
  onReact: (story: Story, kind: string | null) => Promise<void>;
  onClose: () => void;
}) {
  if (action === "react") return <ReactSheet person={person} story={story} onReact={onReact} onClose={onClose} />;
  if (action === "reply") return <ReplySheet person={person} story={story} onClose={onClose} />;
  return <ReactionsSheet story={story} onClose={onClose} />;
}

function SheetHead({ id, title, close }: { id: string; title: ReactNode; close: () => void }) {
  return (
    <div className="sheet__head">
      <h2 id={id}>{title}</h2>
      <button type="button" className="iconbtn" aria-label="Cerrar" onClick={close}><CloseIcon /></button>
    </div>
  );
}

function ReactSheet({ person, story, onReact, onClose }: {
  person: StoryPerson;
  story: Story;
  onReact: (story: Story, kind: string | null) => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pick(kind: string, close: () => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      // Tocar la que ya estaba la saca, como en los mensajes.
      await onReact(story, story.myReaction === kind ? null : kind);
      close();
    } catch (err) {
      setError(messageOf(err, "No pudimos guardar tu reacción. Probá de nuevo."));
      setBusy(false);
    }
  }

  return (
    <ModalSheet labelledBy="story-react-title" sheetClassName="sheet--list" onClose={onClose}>
      {(close) => (
        <>
          <SheetHead id="story-react-title" title="Reaccionar" close={close} />
          <div className="sheet__body story-react">
            <ReactionPicker current={story.myReaction} onPick={(kind) => void pick(kind, close)} label="Elegí una reacción" />
            <p className="muted small">Solo la ve <UserName name={person.name} />, con tu nombre.</p>
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </>
      )}
    </ModalSheet>
  );
}

function ReplySheet({ person, story, onClose }: { person: StoryPerson; story: Story; onClose: () => void }) {
  const navigate = useNavigate();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // La misma clave en cada reintento: si se cortó la respuesta, el mensaje no se manda dos veces.
  const key = useRef({ body: "", value: "" });
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const body = text.trim();

  // Al abrirse, el diálogo enfoca la X. Este efecto corre después y lleva el foco al campo.
  useLayoutEffect(() => inputRef.current?.focus({ preventScroll: true }), []);

  async function send() {
    if (!body || busy) return;
    if (key.current.body !== body) key.current = { body, value: newMessageKey() };
    setBusy(true);
    setError("");
    try {
      const { id } = await api<{ id: string }>("/conversations", { method: "POST", json: { userId: person.id } });
      await api(`/conversations/${id}/messages`, {
        method: "POST",
        headers: { "Idempotency-Key": key.current.value },
        json: { body, storyId: story.id },
      });
      navigate(`/mensajes/${id}`);
    } catch (err) {
      setError(messageOf(err, "No pudimos mandar tu respuesta. Probá de nuevo."));
      setBusy(false);
    }
  }

  return (
    <ModalSheet labelledBy="story-reply-title" sheetClassName="sheet--list" onClose={onClose} closeDisabled={busy}>
      {(close) => (
        <>
          <SheetHead id="story-reply-title" title={<>Responder a <UserName name={person.name} /></>} close={close} />
          <form className="sheet__body story-reply" onSubmit={(event) => { event.preventDefault(); void send(); }}>
            <label className="field">
              <span>Tu mensaje</span>
              <textarea className="input" rows={3} maxLength={2000} ref={inputRef} value={text} onChange={(event) => setText(event.target.value)} />
              <span>Le llega por mensaje privado, junto con esta historia.</span>
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button type="submit" className="btn btn--primary" disabled={!body || busy}>{busy ? "Enviando…" : "Enviar"}</button>
          </form>
        </>
      )}
    </ModalSheet>
  );
}

function ReactionsSheet({ story, onClose }: { story: Story; onClose: () => void }) {
  const navigate = useNavigate();
  const hide = useExplicitBlur();
  const [people, setPeople] = useState<StoryReactor[] | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    api<{ people: StoryReactor[] }>(`/stories/${story.id}/reactions`, { signal: controller.signal })
      .then((data) => { if (!controller.signal.aborted) setPeople(data.people); })
      .catch((err) => { if (!controller.signal.aborted) setError(messageOf(err, "No pudimos cargar las reacciones.")); });
    return () => controller.abort();
  }, [story.id, attempt]);

  return (
    <ModalSheet labelledBy="story-reactions-title" sheetClassName="sheet--list" onClose={onClose}>
      {(close) => (
        <>
          <SheetHead id="story-reactions-title" title="Reacciones" close={close} />
          <div className="story-people__list">
            {error && (
              <div className="notice notice--error">
                <p role="alert">{error}</p>
                <button type="button" className="btn btn--small" onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
              </div>
            )}
            {!people && !error && <p className="muted" role="status">Cargando…</p>}
            {people?.length === 0 && <p className="muted">Todavía no hay reacciones.</p>}
            {people?.map((person) => (
              <button type="button" key={person.id} className="story-person" onClick={() => navigate(`/perfil/${person.id}`)}>
                <StoryAvatar person={person} blur={hide(person)} />
                <span className="story-person__who">
                  <span className="story-person__name"><UserName name={person.name} /></span>
                  <span className="story-person__meta">{reactionLabel(person.kind)}</span>
                </span>
                <ReactionIcon kind={person.kind} size={28} />
              </button>
            ))}
          </div>
        </>
      )}
    </ModalSheet>
  );
}
