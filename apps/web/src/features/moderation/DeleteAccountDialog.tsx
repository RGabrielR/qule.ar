import { useState } from "react";
import { api } from "../../api";
import { UserName } from "../../components/UserName";
import { DialogFocus } from "../../components/DialogFocus";
import { useSheetExit } from "../../components/useSheetExit";

/**
 * Pedido de supresión (Ley 25.326): la administración general borra una cuenta con el mismo código que
 * "Borrar mi cuenta". Solo después de verificar que el pedido llegó desde el mail de la cuenta.
 */
export function DeleteAccountDialog({ userId, name, onClose }: { userId: string; name: string; onClose: (deleted: boolean) => void }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "deleting" | "done">("idle");
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(() => onClose(state === "done"));
  const ready = text.trim().toLowerCase() === "borrar";

  async function remove() {
    if (!ready || state !== "idle") return;
    setState("deleting");
    setError("");
    try {
      await api(`/admin/users/${userId}/delete`, { method: "POST", json: { confirm: "borrar" } });
      setState("done");
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  }

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="delete-account-title" onClick={(e) => e.stopPropagation()}>
        <DialogFocus onClose={close} />
        <h2 id="delete-account-title">Borrar la cuenta de <UserName name={name} /></h2>
        {state === "done" ? (
          <>
            <p className="muted">Listo, la cuenta se borró. Acordate de confirmárselo por mail a la persona.</p>
            <button className="btn btn--primary" onClick={() => close()}>Listo</button>
          </>
        ) : (
          <div className="confirm confirm--danger">
            <p>Usalo solo para un pedido de supresión que llegó desde el mail de la cuenta. Se borra todo, como con "Borrar mi cuenta", y <b>no se puede deshacer</b>. Lo que sea prueba de un reporte queda guardado y, si hay un reporte urgente, también los datos para identificar a la persona.</p>
            <p>Escribí <b>borrar</b> para confirmar.</p>
            <input className="input" value={text} disabled={state === "deleting"} onChange={(e) => setText(e.target.value)} aria-label="Escribí borrar para confirmar" autoCapitalize="off" autoCorrect="off" />
            {error && <p className="error small" role="alert">{error}</p>}
            <div className="row">
              <button className="btn" onClick={() => close()}>Cancelar</button>
              <button className="btn btn--danger" disabled={!ready || state === "deleting"} onClick={() => void remove()}>
                {state === "deleting" ? "Borrando…" : "Borrar cuenta"}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
