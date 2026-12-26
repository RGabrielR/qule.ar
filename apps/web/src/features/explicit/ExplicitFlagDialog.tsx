import { useState } from "react";
import { DialogFocus } from "../../components/DialogFocus";
import { UserName } from "../../components/UserName";

/** Confirmar el aviso de que una foto es explícita: sin este paso era fácil mandarlo sin querer. */
export function ExplicitFlagDialog({ name, onConfirm, onClose }: {
  name: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const close = () => { if (!pending) onClose(); };

  async function confirm() {
    setPending(true);
    setError("");
    try {
      await onConfirm();
    } catch (e) {
      setError((e as Error).message);
      setPending(false);
    }
  }

  return (
    <div className="sheet-backdrop" onClick={close}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="explicit-flag-title" onClick={(event) => event.stopPropagation()}>
        <DialogFocus onClose={close} />
        <h2 id="explicit-flag-title">¿Esta foto es explícita?</h2>
        <p className="muted">
          Avisá solo si se ven genitales o un culo al descubierto. Te la tapamos ahora y moderación la revisa.
          A <UserName name={name} /> no le decimos quién avisó.
        </p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          <button type="button" className="btn" disabled={pending} onClick={close}>Cancelar</button>
          <button type="button" className="btn btn--primary" disabled={pending} onClick={confirm}>Sí, es explícita</button>
        </div>
      </div>
    </div>
  );
}
