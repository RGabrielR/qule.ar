import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import { Avatar } from "../../components/Avatar";
import { CloseIcon } from "../../components/Icons";
import { UserName } from "../../components/UserName";
import type { GroupMessage } from "../../api";
import { AiChip } from "../photos/AiChip";
import { usingKeyboard } from "../../inputModality";

/** Cuántas páginas de mensajes sin ninguna foto se piden solas antes de esperar a que la persona toque el botón. */
const MAX_EMPTY_PAGES = 3;

type Props = {
  groupId: string;
  /** Las fotos del grupo que ya están cargadas, de la más nueva a la más vieja. */
  photos: GroupMessage[];
  /** La foto que se tocó: el visor arranca ahí. */
  startId: string;
  myId: string | undefined;
  blurOf: (author: GroupMessage["author"]) => boolean;
  /** Hay mensajes más viejos sin cargar: al llegar a la última foto se piden. */
  hasOlder: boolean;
  onLoadOlder: () => Promise<void>;
  onWrite: (userId: string) => void;
  onReport: (message: GroupMessage) => void;
  onClose: () => void;
};

/**
 * Las fotos del grupo una abajo de la otra, a pantalla completa: se pasa de una a otra deslizando para arriba, como en
 * las redes. Cada foto dice quién la mandó, con atajos para ver su perfil o escribirle.
 */
export function GroupPhotoFeed({ groupId, photos, startId, myId, blurOf, hasOlder, onLoadOlder, onWrite, onReport, onClose }: Props) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!usingKeyboard() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    dialog?.showModal();
    if (dialog && !usingKeyboard()) dialog.focus();
    document.getElementById(`gpf-${startId}`)?.scrollIntoView({ block: "start" });
    // Solo al abrir: después cada uno se mueve solo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Volver (el gesto del celular o el botón del navegador) cierra las fotos y te deja en el grupo: abrirlas suma un paso
  // al historial, con una marca propia para reconocerlo. Igual que en ChatPhotoViewer.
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

  // Cerca de la última foto se piden mensajes más viejos. Una página puede no traer ninguna foto: se sigue con la
  // siguiente, pero con un tope, para no recorrer todo el historial de un grupo que casi no tiene fotos.
  const [loading, setLoading] = useState(false);
  const [emptyPages, setEmptyPages] = useState(0);
  const count = useRef(photos.length);
  count.current = photos.length;
  const loadOlder = useCallback(async () => {
    const before = count.current;
    setLoading(true);
    await onLoadOlder();
    setLoading(false);
    setEmptyPages((pages) => (count.current > before ? 0 : pages + 1));
  }, [onLoadOlder]);
  const auto = hasOlder && !loading && emptyPages < MAX_EMPTY_PAGES;
  useEffect(() => {
    const end = endRef.current;
    if (!end || !auto) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) void loadOlder();
    }, { root: listRef.current, rootMargin: "0px 0px 100% 0px" });
    observer.observe(end);
    return () => observer.disconnect();
  }, [auto, emptyPages, photos.length, loadOlder]);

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
      <div className="photo-feed__list" ref={listRef}>
        {photos.map((m) => {
          const mine = m.author.id === myId;
          return (
            <article className="photo-feed__item" id={`gpf-${m.id}`} key={m.id} aria-label={`Foto de ${m.author.name}`}>
              <div className="photo-feed__photo">
                {/* La foto ajena ya trae escrito quién la mira (lo hace el servidor) */}
                <img src={`/api/groups/${groupId}/messages/${m.id}/photo`} alt={`Foto de ${m.author.name}`} loading="lazy" draggable={false} onContextMenu={(e) => e.preventDefault()} />
                <AiChip origin={m.photoAi} className="ai-chip--viewer" />
              </div>
              <footer className="photo-feed__author">
                <Link to={`/perfil/${m.author.id}`} className="photo-feed__who" replace onClick={onClose} aria-label={`Ver perfil de ${m.author.name}`}>
                  <Avatar src={m.author.photo} name={m.author.name} size={36} blur={blurOf(m.author)} />
                  <UserName name={m.author.name} />
                </Link>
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
        <div ref={endRef} className="photo-feed__end">
          {!hasOlder ? <p className="muted small">No hay más fotos en este grupo.</p>
            : loading || auto ? <p className="muted small">Buscando fotos anteriores…</p>
            : <button type="button" className="btn btn--small" onClick={() => void loadOlder()}>Buscar fotos más viejas</button>}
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
