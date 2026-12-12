import { useLayoutEffect, useRef } from "react";
import { CloseIcon } from "../../components/Icons";
import type { AiOrigin } from "../../api";
import { AiChip } from "../photos/AiChip";
import { usingKeyboard } from "../../inputModality";
import { usePinchZoom } from "../photos/usePinchZoom";
import { useSwipeToDismiss } from "./useSwipeToDismiss";

/** Visor de una foto del chat. `watermark`: la foto te la mandaron (el servidor ya le escribió quién la mira). */
export function ChatPhotoViewer({ src, onClose, watermark = false, ai }: { src: string; onClose: () => void; watermark?: boolean; ai?: AiOrigin }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const photoRef = useRef<HTMLDivElement>(null);
  const shadeRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  // Deslizar la foto para arriba o para abajo la cierra, como en las apps de mensajería
  // Pellizcar o doble toque amplía la foto; ampliada, deslizar la mueve en vez de cerrarla
  const { zoomed } = usePinchZoom({ stage: stageRef, target: () => stageRef.current?.querySelector<HTMLElement>(".zoomable") ?? null });
  useSwipeToDismiss({
    stage: stageRef, photo: photoRef, fade: [shadeRef, barRef], onDismiss: () => dialogRef.current?.close(), blocked: () => zoomed.current,
  });

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    // Con el dedo, la foto que se tocó suelta el foco antes de abrir: si no, al cerrar el navegador se lo devuelve y
    // se ve un instante con el anillo de foco
    if (!usingKeyboard() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    dialog?.showModal();
    // showModal pone el foco en la cruz: abierta con el dedo, el foco va al visor en sí (sin anillo en la cruz)
    if (dialog && !usingKeyboard()) dialog.focus();
  }, []);

  function closed() {
    // Al cerrar, el foco vuelve a la foto del chat: si se usó el dedo, que no quede marcada con el anillo
    if (!usingKeyboard() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    onClose();
  }

  return (
    <dialog ref={dialogRef} className={`lightbox lightbox--swipe chat-photo-viewer${watermark ? " private-media" : ""}`} aria-label="Foto del chat" tabIndex={-1} onClose={closed}>
      <div className="lightbox__shade" ref={shadeRef} aria-hidden="true" />
      <header className="lightbox__bar" ref={barRef}>
        <span>Foto del chat</span>
        <button type="button" className="iconbtn" aria-label="Cerrar foto" onClick={() => dialogRef.current?.close()}>
          <CloseIcon />
        </button>
      </header>
      <div className="lightbox__stage" ref={stageRef}>
        <div className="lightbox__slide" ref={photoRef}>
          {/* La foto ajena ya trae escrito quién la mira (lo hace el servidor) */}
          <img className="zoomable" src={src} alt="Foto del chat" draggable={false} onContextMenu={watermark ? (e) => e.preventDefault() : undefined} />
        </div>
        <AiChip origin={ai} className="ai-chip--viewer" />
      </div>
    </dialog>
  );
}
