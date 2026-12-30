import { DialogFocus } from "../../components/DialogFocus";
import { backdropClick } from "../../components/backdropClick";

/** Antes del primer audio: quien graba tiene que saber quién lo escucha y que igual lo pueden grabar. */
export function AudioNoticeDialog({ onAccept, onClose }: { onAccept: () => void; onClose: () => void }) {
  return (
    <div className="sheet-backdrop" {...backdropClick(onClose)}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="audio-notice-title" onClick={(event) => event.stopPropagation()}>
        <DialogFocus onClose={onClose} />
        <h2 id="audio-notice-title">Antes de grabar</h2>
        <p className="muted">
          Tu audio lo escucha quien está en el grupo. Solo vos podés guardarlo desde la app, pero alguien podría grabarlo
          con otro dispositivo y tu voz puede reconocerse. Mandá solo lo que te sientas bien compartiendo.
        </p>
        <div className="row">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn--primary" onClick={onAccept}>Entendido, grabar</button>
        </div>
      </div>
    </div>
  );
}
