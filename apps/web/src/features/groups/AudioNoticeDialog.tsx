import { DialogFocus } from "../../components/DialogFocus";

/** Antes del primer audio: quien graba tiene que saber que puede circular. */
export function AudioNoticeDialog({ onAccept, onClose }: { onAccept: () => void; onClose: () => void }) {
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="audio-notice-title" onClick={(event) => event.stopPropagation()}>
        <DialogFocus onClose={onClose} />
        <h2 id="audio-notice-title">Antes de grabar</h2>
        <p className="muted">
          Los audios se pueden guardar y compartir fuera de qule.ar. Quien lo guarda queda marcado en la copia, pero tu
          voz puede reconocerse. Mandá solo lo que te sientas bien compartiendo.
        </p>
        <div className="row">
          <button type="button" className="btn" onClick={onClose}>Cancelar</button>
          <button type="button" className="btn btn--primary" onClick={onAccept}>Entendido, grabar</button>
        </div>
      </div>
    </div>
  );
}
