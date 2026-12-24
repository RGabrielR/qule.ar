import { useEffect, useState, type ReactNode } from "react";
import { DialogFocus } from "../../components/DialogFocus";
import { useSheetExit } from "../../components/useSheetExit";
import { preparePhotoForUpload } from "./preparePhoto";

/** La foto que se pegó o se arrastró, antes de mandarla: se ve cuál es y a quién le va a llegar. */
export function PhotoPreviewDialog({ file, chosen, to, canExpire = false, onSend, onClose }: {
  file: File;
  chosen: number;
  to: ReactNode;
  canExpire?: boolean;
  onSend: (file: File, expiring: boolean) => void;
  onClose: () => void;
}) {
  const [src, setSrc] = useState("");
  const [expiring, setExpiring] = useState(false);
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(onClose);

  useEffect(() => {
    let alive = true;
    let url = "";
    // Pasa por el mismo control que al subirla: avisa si pesa de más, y convierte las HEIC para poder mostrarlas
    preparePhotoForUpload(file).then((prepared) => {
      if (!alive) return;
      url = URL.createObjectURL(prepared);
      setSrc(url);
    }).catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [file]);

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <form className="sheet photo-preview" role="dialog" aria-modal aria-labelledby="photo-preview-title"
        onClick={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (src && !error) close(() => { onClose(); onSend(file, expiring); });
        }}>
        <DialogFocus onClose={close} />
        <h2 id="photo-preview-title">Mandar foto a {to}</h2>
        {error ? <p className="error" role="alert">{error}</p>
          : src ? <img src={src} alt="La foto que vas a mandar" onError={() => setError("No pudimos leer esta imagen. Probá con otra.")} />
            : <p className="muted" role="status">Preparando foto…</p>}
        {chosen > 1 && <p className="muted small">Elegiste {chosen}: va de a una, esta es la primera.</p>}
        {canExpire && !error && (
          <label className="check">
            <input type="checkbox" checked={expiring} onChange={(event) => setExpiring(event.target.checked)} />
            Foto temporal: se ve una vez, 10 s
          </label>
        )}
        <div className="row">
          <button type="button" className="btn" onClick={() => close()}>Cancelar</button>
          <button className="btn btn--primary" autoFocus disabled={Boolean(error)} aria-disabled={!src}>Mandar</button>
        </div>
      </form>
    </div>
  );
}
