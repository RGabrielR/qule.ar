import { useState } from "react";
import { DialogFocus } from "../../components/DialogFocus";
import { UserName } from "../../components/UserName";
import { backdropClick } from "../../components/backdropClick";

export function ConversationActionDialog({ action, name, count = 1, onConfirm, onClose }: {
  action: "remove" | "block";
  name?: string;
  /** Vaciar varios chats seleccionados a la vez. */
  count?: number;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const blocking = action === "block";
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
      <div className="sheet" role="dialog" aria-modal aria-labelledby="chat-action-title" onClick={(event) => event.stopPropagation()}>
        <DialogFocus onClose={close} />
        <h2 id="chat-action-title">{blocking ? <>¿Bloquear a <UserName name={name ?? "esta cuenta"} />?</> : count > 1 ? `¿Vaciar ${count} chats?` : "¿Vaciar este chat?"}</h2>
        <p className="muted">
          {blocking
            ? "El bloqueo impide que se vean o se escriban y oculta sus mensajes en los grupos."
            : "Vas a dejar de ver el historial en tu cuenta. La otra persona conserva su historial y los archivos siguen guardados. Si vuelven a escribirse, vas a ver los mensajes nuevos."}
        </p>
        {error && <p className="error" role="alert">{blocking ? "No se pudo bloquear." : count > 1 ? "No se pudieron vaciar todos." : "No se pudo vaciar el chat."} Probá de nuevo.</p>}
        <div className="row">
          <button className="btn" disabled={pending} onClick={close}>Cancelar</button>
          <button className="btn btn--danger" disabled={pending} onClick={confirm}>{blocking ? "Bloquear" : count > 1 ? `Vaciar ${count}` : "Vaciar chat"}</button>
        </div>
      </div>
    </div>
  );
}
