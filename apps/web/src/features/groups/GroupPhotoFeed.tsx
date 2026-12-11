import { useEffect, useLayoutEffect, useRef } from "react";
import { Link } from "react-router";
import { Avatar } from "../../components/Avatar";
import { CloseIcon } from "../../components/Icons";
import { UserName } from "../../components/UserName";
import type { GroupMessage } from "../../api";
import { AiChip } from "../photos/AiChip";
import { usingKeyboard } from "../../inputModality";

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
  onLoadOlder: () => void;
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
  const asked = useRef(0);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!usingKeyboard() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    dialog?.showModal();
    if (dialog && !usingKeyboard()) dialog.focus();
    document.getElementById(`gpf-${startId}`)?.scrollIntoView({ block: "start" });
    // Solo al abrir: después cada uno se mueve solo
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Al llegar a la última foto se piden mensajes más viejos, una vez por cada tanda de fotos
  useEffect(() => {
    const end = endRef.current;
    if (!end || !hasOlder) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && asked.current !== photos.length) {
        asked.current = photos.length;
        onLoadOlder();
      }
    }, { root: listRef.current, rootMargin: "0px 0px 100% 0px" });
    observer.observe(end);
    return () => observer.disconnect();
  }, [hasOlder, photos.length, onLoadOlder]);

  function closed() {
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
                <Link to={`/perfil/${m.author.id}`} className="photo-feed__who" onClick={onClose} aria-label={`Ver perfil de ${m.author.name}`}>
                  <Avatar src={m.author.photo} name={m.author.name} size={36} blur={blurOf(m.author)} />
                  <UserName name={m.author.name} />
                </Link>
                {!mine && (
                  <div className="photo-feed__actions">
                    <Link to={`/perfil/${m.author.id}`} className="btn btn--small" onClick={onClose}>Ver perfil</Link>
                    <button type="button" className="btn btn--small" onClick={() => { onClose(); onWrite(m.author.id); }}>Escribirle</button>
                    <button type="button" className="btn btn--small btn--ghost photo-feed__report" onClick={() => onReport(m)}>Reportar</button>
                  </div>
                )}
              </footer>
            </article>
          );
        })}
        <div ref={endRef} className="photo-feed__end">
          {hasOlder ? <p className="muted small">Buscando fotos anteriores…</p> : <p className="muted small">No hay más fotos en este grupo.</p>}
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
