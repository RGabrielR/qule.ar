import { useState } from "react";
import { api } from "../../api";
import { UserName } from "../../components/UserName";
import { DialogFocus } from "../../components/DialogFocus";
import { useSheetExit } from "../../components/useSheetExit";

/** Conservar datos de una cuenta por un posible delito, aunque después se borre. Solo la administración general. */
export function HoldDialog({ userId, name, onClose }: { userId: string; name: string; onClose: () => void }) {
  const [reason, setReason] = useState("");
  const [withId, setWithId] = useState("");
  const [state, setState] = useState<"idle" | "saving" | "done">("idle");
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(onClose);
  const ready = reason.trim().length >= 10;

  async function save() {
    if (!ready || state !== "idle") return;
    setState("saving");
    setError("");
    try {
      await api("/admin/holds", { method: "POST", json: { userId, reason: reason.trim(), withId: withId.trim() } });
      setState("done");
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  }

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="hold-title" onClick={(e) => e.stopPropagation()}>
        <DialogFocus onClose={close} />
        <h2 id="hold-title">Conservar datos de <UserName name={name} /></h2>
        {state === "done" ? (
          <>
            <p className="muted">Listo. Lo encontrás en la pestaña Datos conservados.</p>
            <button className="btn btn--primary" onClick={() => close()}>Listo</button>
          </>
        ) : (
          <div className="stack">
            <p className="small">
              Usalo solo si hay un indicio concreto de un delito: por ejemplo, una amenaza o un encuentro que terminó mal. Guardamos una copia de los
              datos de la cuenta y de sus fotos públicas por un año, aunque la borre. Si hay una denuncia, después se puede extender. La persona no recibe un aviso.
            </p>
            <label className="field">
              <span>Qué pasó</span>
              <textarea className="input" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <label className="field">
              <span>ID de la otra persona (opcional)</span>
              <input className="input" value={withId} maxLength={200} onChange={(e) => setWithId(e.target.value)} autoCapitalize="off" autoCorrect="off" />
              <span className="muted small">Si lo ponés, también se guarda la charla entre las dos cuentas. Nadie la lee en el panel.</span>
            </label>
            {error && <p className="error small" role="alert">{error}</p>}
            <div className="row">
              <button className="btn" onClick={() => close()}>Cancelar</button>
              <button className="btn btn--primary" disabled={!ready || state === "saving"} onClick={() => void save()}>
                {state === "saving" ? "Guardando…" : "Conservar datos"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
