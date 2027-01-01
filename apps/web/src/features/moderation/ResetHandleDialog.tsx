import { useState } from "react";
import { api } from "../../api";
import { DialogFocus } from "../../components/DialogFocus";
import { UserName } from "../../components/UserName";
import { useSheetExit } from "../../components/useSheetExit";

/** Sacarle el usuario a alguien que se hace pasar por otra persona, o que pidió sacarlo. Solo administración general. */
export function ResetHandleDialog({ userId, name, handle, onClose }: { userId: string; name: string; handle: string; onClose: (done: boolean) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(() => onClose(false));

  async function reset() {
    setSaving(true);
    setError("");
    try {
      await api(`/admin/users/${userId}/handle`, { method: "DELETE" });
      close(() => onClose(true));
    } catch (e) {
      setError((e as Error).message);
      setSaving(false);
    }
  }

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="reset-handle-title" onClick={(e) => e.stopPropagation()}>
        <DialogFocus onClose={close} />
        <h2 id="reset-handle-title">¿Sacarle @{handle} a <UserName name={name} />?</h2>
        <p className="muted">Usalo si se hace pasar por otra persona o si pidió sacarlo. Los links con ese usuario dejan de andar y nadie más lo va a poder usar. La persona puede elegir otro.</p>
        {error && <p className="error small" role="alert">{error}</p>}
        <div className="row">
          <button className="btn" disabled={saving} onClick={() => close()}>Cancelar</button>
          <button className="btn btn--danger" disabled={saving} onClick={() => void reset()}>{saving ? "Sacando…" : "Sacar usuario"}</button>
        </div>
      </div>
    </div>
  );
}
