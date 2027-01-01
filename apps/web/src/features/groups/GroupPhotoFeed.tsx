import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { api, getSocket, type GroupMessage, type ReactionEvent } from "../../api";
import { Avatar } from "../../components/Avatar";
import { CloseIcon, ReactIcon } from "../../components/Icons";
import { myReaction, ReactionBar, ReactionPicker } from "../../components/Reactions";
import { UserName } from "../../components/UserName";
import { usingKeyboard } from "../../inputModality";
import { ExplicitVeil } from "../explicit/ExplicitVeil";
import { useHideExplicit } from "../explicit/useExplicitBlur";
import { AiChip } from "../photos/AiChip";
import { usePinchZoom } from "../photos/usePinchZoom";

type Page = { photos: GroupMessage[]; hasOlder: boolean; hasNewer: boolean };

type Props = {
  groupId: string;
  /** La foto que se tocó: el visor arranca ahí. Sin foto, arranca en la última del grupo. */
  start: GroupMessage | null;
  myId: string | undefined;
  blurOf: (author: GroupMessage["author"]) => boolean;
  onWrite: (userId: string) => void;
  onReport: (message: GroupMessage) => void;
  onClose: () => void;
};

/** A cuántas fotos de cada punta se pide la página que sigue, para que no haya que esperar. */
const PRELOAD = 8;
/** Cuántas fotos se bajan antes de llegar, para el lado en que se está pasando. */
const AHEAD = 4;

/**
 * Las fotos del grupo una abajo de la otra, a pantalla completa y de la más nueva a la más vieja: para abajo siguen las
 * viejas y para arriba las nuevas, como en las redes. En cada foto se ve quién la mandó y se puede reaccionar, ver el
 * perfil, escribirle o reportarla.
 */
export function GroupPhotoFeed({ groupId, start, myId, blurOf, onWrite, onReport, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [photos, setPhotos] = useState<GroupMessage[]>(start ? [start] : []);
  const [more, setMore] = useState({ older: true, newer: Boolean(start) });
  const [ready, setReady] = useState(false);
  // Qué pedido falló, para poder repetirlo
  const [failed, setFailed] = useState<{ direction: "start" | "older" | "newer"; from?: string } | null>(null);
  const [pickerFor, setPickerFor] = useState<string | null>(null);
  const loading = useRef(false);
  // Las explícitas van tapadas para quien lo eligió, hasta que pida verlas
  const hideExplicit = useHideExplicit();
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
  // Qué fotos se piden. Con loading="lazy" lo decide el navegador, y Safari adelanta una sola: pasando rápido se esperaba
  // en una de cada dos. Primero van la que se abrió y la que sigue, para que con mala conexión las demás no les saquen lugar.
  const [view, setView] = useState({ id: start?.id, step: 1 });
  // Pellizcar o doble toque amplía la foto que se está mirando; al pasar a otra vuelve a su tamaño
  usePinchZoom({
    stage: listRef, resetKey: view.id, scrolls: true,
    target: () => listRef.current?.querySelector<HTMLElement>('[data-current="true"] .zoomable') ?? null,
  });
  const [firstDone, setFirstDone] = useState(false);
  const [wanted, setWanted] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!photos.length) return;
    const at = Math.max(0, photos.findIndex((m) => m.id === view.id));
    const [before, after] = !firstDone ? [0, 1] : view.step > 0 ? [1, AHEAD] : [AHEAD, 1];
    const near = photos.slice(Math.max(0, at - before), at + after + 1);
    // Las que ya se pidieron quedan: sacarlas cortaría la descarga
    setWanted((ids) => near.every((m) => ids.has(m.id)) ? ids : new Set([...ids, ...near.map((m) => m.id)]));
  }, [photos, view, firstDone]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!usingKeyboard() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    dialog?.showModal();
    if (dialog && !usingKeyboard()) dialog.focus();
  }, []);

  // Volver (el gesto del celular o el botón del navegador) cierra las fotos y te deja en el grupo: abrirlas suma un paso
  // al historial, con una marca propia para reconocerlo.
  const nav = useNavigate();
  const location = useLocation();
  const [mark] = useState(() => Math.random().toString(36).slice(2));
  const ownEntry = () => (window.history.state?.usr as { chatPhoto?: string } | null)?.chatPhoto === mark;
  const pushed = useRef(false);
  useEffect(() => {
    // Una sola vez, aunque React monte dos veces en desarrollo
    if (!pushed.current) {
      pushed.current = true;
      nav(`${location.pathname}${location.search}`, { state: { ...(location.state ?? {}), chatPhoto: mark }, preventScrollReset: true });
    }
    const back = () => {
      if (!ownEntry()) dialogRef.current?.close();
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Dónde está parada la persona: al sumar fotos arriba o sacar una, la que se está mirando no se mueve
  const current = useRef<{ id: string | null; offset: number }>({ id: start?.id ?? null, offset: 0 });
  const itemHeight = () => listRef.current?.querySelector(".photo-feed__item")?.getBoundingClientRect().height ?? 0;
  useLayoutEffect(() => {
    const list = listRef.current;
    const height = itemHeight();
    // Sin una foto de partida (desde el menú), arranca en la más nueva
    if (!current.current.id && photos.length) current.current = { id: photos[0].id, offset: 0 };
    const index = photos.findIndex((m) => m.id === current.current.id);
    if (!list || !height || index < 0) return;
    const top = index * height + current.current.offset;
    if (Math.abs(list.scrollTop - top) > 1) list.scrollTop = top;
  }, [photos]);

  const load = useCallback(async (direction: "start" | "older" | "newer", from?: string) => {
    if (loading.current) return;
    loading.current = true;
    setFailed(null);
    const param = { start: "around", older: "before", newer: "after" }[direction];
    try {
      const page = await api<Page>(`/groups/${groupId}/photos${from ? `?${param}=${from}` : ""}`);
      setPhotos((list) => {
        if (direction === "start") return page.photos;
        const known = new Set(list.map((m) => m.id));
        const fresh = page.photos.filter((m) => !known.has(m.id));
        return direction === "older" ? [...list, ...fresh] : [...fresh, ...list];
      });
      setMore((m) => direction === "start" ? { older: page.hasOlder, newer: page.hasNewer }
        : direction === "older" ? { ...m, older: page.hasOlder } : { ...m, newer: page.hasNewer });
      setReady(true);
    } catch {
      setFailed({ direction, from });
    } finally {
      loading.current = false;
    }
  }, [groupId]);

  const startId = start?.id;
  useEffect(() => { void load("start", startId); }, [load, startId]);

  /** Anota qué foto se está mirando y, cerca de una punta, pide las que siguen. */
  const track = useCallback(() => {
    const list = listRef.current;
    const height = itemHeight();
    if (!list || !height || !photos.length) return;
    const index = Math.min(photos.length - 1, Math.max(0, Math.round(list.scrollTop / height)));
    if (current.current.id !== photos[index].id) setPickerFor(null);
    setView((v) => v.id === photos[index].id ? v
      : { id: photos[index].id, step: index < photos.findIndex((m) => m.id === v.id) ? -1 : 1 });
    current.current = { id: photos[index].id, offset: list.scrollTop - index * height };
    if (!ready || failed) return;
    if (more.older && index >= photos.length - PRELOAD) void load("older", photos[photos.length - 1].id);
    else if (more.newer && index < PRELOAD) void load("newer", photos[0].id);
  }, [photos, more, ready, failed, load]);
  // También al llegar una página: puede hacer falta la que sigue sin que nadie deslice
  useEffect(() => { track(); }, [track]);

  useEffect(() => {
    const s = getSocket();
    const drop = (id: string) => setPhotos((list) => list.some((m) => m.id === id) ? list.filter((m) => m.id !== id) : list);
    const onDeleted = (p: { id: string; groupId: string }) => { if (p.groupId === groupId) drop(p.id); };
    const onVisibility = (p: { id: string; groupId: string; hidden: boolean }) => { if (p.groupId === groupId && p.hidden) drop(p.id); };
    const onReaction = (p: ReactionEvent) => { if (p.scope === "group" && p.groupId === groupId) setReactions(p.messageId, p.reactions); };
    s.on("group:deleted", onDeleted);
    s.on("group:photo-visibility", onVisibility);
    s.on("reaction", onReaction);
    return () => {
      s.off("group:deleted", onDeleted);
      s.off("group:photo-visibility", onVisibility);
      s.off("reaction", onReaction);
    };
  }, [groupId]);

  function setReactions(id: string, reactions: GroupMessage["reactions"]) {
    setPhotos((list) => list.some((m) => m.id === id) ? list.map((m) => m.id === id ? { ...m, reactions } : m) : list);
  }

  async function react(m: GroupMessage, kind: string) {
    setPickerFor(null);
    try {
      const { reactions } = await api<{ reactions: GroupMessage["reactions"] }>(`/reactions/group/${m.id}`, { method: "PUT", json: { kind } });
      setReactions(m.id, reactions);
    } catch (e) {
      alert((e as Error).message);
    }
  }

  function closed() {
    // Cerradas con la cruz: se saca el paso que sumaron al abrirse
    if (ownEntry()) nav(-1);
    if (!usingKeyboard() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onClose();
  }

  // La pantalla del grupo queda montada al ir al perfil o a la charla: el visor se cierra antes de salir, si no
  // quedaría encima de la pantalla nueva
  return (
    <dialog ref={dialogRef} className="lightbox photo-feed private-media" aria-label="Fotos del grupo" tabIndex={-1} onClose={closed}>
      <div className="photo-feed__list" ref={listRef} onScroll={track}>
        {photos.map((m) => {
          const mine = m.author.id === myId;
          const covered = Boolean(m.photoExplicit) && hideExplicit && !mine && !revealed.has(m.id);
          return (
            <article className="photo-feed__item" key={m.id} data-current={m.id === (view.id ?? photos[0].id)} aria-label={`Foto de ${m.author.name}`}>
              <div className={covered ? "photo-feed__photo photo-feed__photo--blur" : "photo-feed__photo"}>
                {/* La foto ajena ya trae escrito quién la mira (lo hace el servidor) */}
                {wanted.has(m.id) && (
                  <img className={covered ? undefined : "zoomable"} src={`/api/groups/${groupId}/messages/${m.id}/photo`} alt={covered ? "Foto tapada" : `Foto de ${m.author.name}`} draggable={false}
                    onLoad={() => setFirstDone(true)} onError={() => setFirstDone(true)} onContextMenu={(e) => e.preventDefault()} />
                )}
                <AiChip origin={m.photoAi} className="ai-chip--viewer" />
                {covered && (
                  <ExplicitVeil label={m.photoExplicit === "pending" ? "Foto sin revisar todavía" : undefined}
                    onReveal={() => setRevealed((ids) => new Set(ids).add(m.id))} />
                )}
              </div>
              <footer className="photo-feed__author">
                {pickerFor === m.id && (
                  <div className="photo-feed__picker">
                    <ReactionPicker current={myReaction(m.reactions, myId)} onPick={(kind) => void react(m, kind)} />
                  </div>
                )}
                <Link to={`/perfil/${m.author.id}`} className="photo-feed__who" replace onClick={onClose} aria-label={`Ver perfil de ${m.author.name}`}>
                  <Avatar src={m.author.photo} name={m.author.name} size={36} blur={blurOf(m.author)} />
                  <UserName name={m.author.name} />
                </Link>
                <button type="button" className="iconbtn" aria-label="Reaccionar" aria-expanded={pickerFor === m.id} onClick={() => setPickerFor((id) => id === m.id ? null : m.id)}>
                  <ReactIcon />
                </button>
                <ReactionBar reactions={m.reactions} myId={myId} onToggle={(kind) => void react(m, kind)} />
                {!mine && (
                  <div className="photo-feed__actions">
                    <Link to={`/perfil/${m.author.id}`} className="btn btn--small" replace onClick={onClose}>Ver perfil</Link>
                    <button type="button" className="btn btn--small" onClick={() => { dialogRef.current?.close(); onWrite(m.author.id); }}>Escribirle</button>
                    <button type="button" className="btn btn--small btn--ghost photo-feed__report" onClick={() => { dialogRef.current?.close(); onReport(m); }}>Reportar</button>
                  </div>
                )}
              </footer>
            </article>
          );
        })}
        {/* Solo frena ahí si es el final de verdad: si no, al sumar fotos el navegador lo seguiría hasta abajo de todo */}
        <div className={`photo-feed__end${failed || (ready && !more.older) ? " photo-feed__end--stop" : ""}`}>
          {failed ? <button type="button" className="btn btn--small" onClick={() => void load(failed.direction, failed.from)}>No se pudo cargar. Probar de nuevo</button>
            : !ready || more.older ? <p className="muted small">Buscando más fotos…</p>
            : <p className="muted small">{photos.length ? "No hay más fotos en este grupo." : "Todavía no hay fotos en este grupo."}</p>}
        </div>
      </div>
      {/* Después de la lista para quedar encima sin z-index */}
      <header className="lightbox__bar photo-feed__bar">
        <span>Fotos del grupo</span>
        <button type="button" className="iconbtn" aria-label="Cerrar fotos" onClick={() => dialogRef.current?.close()}>
          <CloseIcon />
        </button>
      </header>
    </dialog>
  );
}
