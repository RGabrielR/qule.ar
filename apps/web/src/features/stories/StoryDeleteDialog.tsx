import { useRef, useState } from "react";
import { ModalSheet } from "../../components/ModalSheet";

/**
 * Confirmación propia para borrar una foto propia desde el visor, con el contexto de cuál se borra.
 * Foco atrapado y devuelto por el diálogo nativo; si falla, el error queda en la hoja y se puede reintentar.
 */
export function StoryDeleteDialog({
  position,
  total,
  onDelete,
  onClose,
}: {
  position: number;
  total: number;
  onDelete: () => Promise<void>;
  /** `deleted` avisa si se borró de verdad, para llevar el foco a un lugar lógico. */
  onClose: (deleted: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const deleted = useRef(false);

  async function confirm(close: () => void) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onDelete();
      deleted.current = true;
      setBusy(false);
      close();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : "No pudimos borrar la historia. Probá de nuevo.");
      setBusy(false);
    }
  }

  return (
    <ModalSheet
      labelledBy="story-delete-title"
      sheetClassName="story-delete-sheet"
      onClose={() => onClose(deleted.current)}
      closeDisabled={busy}
    >
      {(close) => (
        <>
          <h2 id="story-delete-title">¿Borrar la foto {position} de {total} de tu historia?</h2>
          <p className="muted">No se puede deshacer.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row">
            <button type="button" className="btn" disabled={busy} onClick={() => { if (!busy) close(); }}>
              Cancelar
            </button>
            <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void confirm(close)}>
              {busy ? "Borrando…" : error ? "Reintentar" : "Borrar"}
            </button>
          </div>
        </>
      )}
    </ModalSheet>
  );
}
