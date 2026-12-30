import { useState } from "react";
import { DialogFocus } from "../../components/DialogFocus";
import { backdropClick } from "../../components/backdropClick";

/** Confirmar la salida de un grupo, desde la lista (mantener apretado → Salir del grupo) o desde la pantalla de descanso. */
export function LeaveGroupDialog({ name, owner, comeback = "Para volver vas a tener que pedir ingreso de nuevo.", onConfirm, onClose }: {
  name: string;
  owner: boolean;
  /** Qué hace falta para volver, si no alcanza con pedir ingreso. */
  comeback?: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const close = () => { if (!pending) onClose(); };

  async function confirm() {
    setPending(true);
    setError(false);
    try {
      await onConfirm();
      onClose();
    } catch {
      setError(true);
      setPending(false);
    }
  }

  return (
    <div className="sheet-backdrop" {...backdropClick(close)}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="leave-group-title" onClick={(event) => event.stopPropagation()}>
        <DialogFocus onClose={close} />
        <h2 id="leave-group-title">¿Salir de {name}?</h2>
        <p className="muted">
          {comeback}
          {owner && " Como sos el dueño, el grupo pasa a un moderador o al miembro más antiguo. Si no queda nadie, se cierra."}
        </p>
        {error && <p className="error" role="alert">No pudimos sacarte del grupo. Probá de nuevo.</p>}
        <div className="row">
          <button className="btn" disabled={pending} onClick={close}>Cancelar</button>
          <button className="btn btn--danger" disabled={pending} onClick={confirm}>Salir</button>
        </div>
      </div>
    </div>
  );
}
