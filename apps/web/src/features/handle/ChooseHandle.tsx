import { cleanHandle, HANDLE_MAX, handleProblem } from "@mortero/shared/handle";
import { useState, type FormEvent } from "react";
import { useMe } from "../../App";
import { api } from "../../api";
import { DialogFocus } from "../../components/DialogFocus";
import { useSheetExit } from "../../components/useSheetExit";

/** En Yo, para quien todavía no tiene usuario: lo elige una sola vez. Cuando ya tiene, se ve debajo del nombre. */
export function ChooseHandle() {
  const [open, setOpen] = useState(false);
  return (
    <>
    <section className="album my-profile__album">
      <div>
        <h2 className="album__title">Tu usuario</h2>
        <p className="muted small">Un @ único para compartir tu perfil y que te encuentren.</p>
      </div>
      <button type="button" className="btn btn--small" onClick={() => setOpen(true)}>Elegir</button>
    </section>
    {open && <ChooseHandleDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function ChooseHandleDialog({ onClose }: { onClose: () => void }) {
  const { reload } = useMe();
  const [text, setText] = useState("");
  // Primero se escribe y después se confirma: no se puede cambiar
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(onClose);
  const handle = cleanHandle(text);

  function review(event: FormEvent) {
    event.preventDefault();
    const problem = handleProblem(handle);
    setError(problem ?? "");
    setConfirming(!problem);
  }

  async function save() {
    setSaving(true);
    setError("");
    try {
      await api("/me/handle", { method: "PUT", json: { handle } });
      close(() => { onClose(); void reload(); });
    } catch (e) {
      setError((e as Error).message);
      setConfirming(false);
      setSaving(false);
    }
  }

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="handle-title" onClick={(e) => e.stopPropagation()}>
        <DialogFocus onClose={close} />
        {confirming ? (
          <>
            <h2 id="handle-title">¿Querés ser @{handle}?</h2>
            <p className="muted"><b>No vas a poder cambiarlo.</b> Lo va a ver cualquiera que entre a tu perfil.</p>
            <div className="row">
              <button type="button" className="btn" disabled={saving} onClick={() => setConfirming(false)}>Volver</button>
              <button type="button" className="btn btn--primary" disabled={saving} onClick={() => void save()}>{saving ? "Guardando…" : "Sí, es ese"}</button>
            </div>
          </>
        ) : (
          <form className="stack" onSubmit={review}>
            <h2 id="handle-title">Elegí tu usuario</h2>
            <p className="muted small">Se elige una sola vez. Si no querés que te reconozcan, no uses tu nombre real ni el mismo de tus redes.</p>
            <label className="field">
              <span>Usuario</span>
              <input className="input" value={text} maxLength={HANDLE_MAX + 1} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                aria-describedby="handle-link" aria-invalid={Boolean(error)} onChange={(e) => { setText(e.target.value); setError(""); }} />
            </label>
            <p className="muted small handle-link" id="handle-link">Tu link: {window.location.host}/{handle || "usuario"}</p>
            {error && <p className="error small" role="alert">{error}</p>}
            <div className="row">
              <button type="button" className="btn" onClick={() => close()}>Cancelar</button>
              <button className="btn btn--primary" disabled={!handle}>Seguir</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
