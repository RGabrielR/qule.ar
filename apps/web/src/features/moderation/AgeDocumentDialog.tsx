import { useState } from "react";
import { api } from "../../api";
import { UserName } from "../../components/UserName";
import { DialogFocus } from "../../components/DialogFocus";
import { useSheetExit } from "../../components/useSheetExit";

export type KeptAgeDocument = { id: string; approved: boolean; reviewedAt: string | null };

const day = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });

/** El documento con el que alguien verificó su edad, ya revisado. Solo la administración general. */
export function AgeDocumentDialog({ document: doc, name, onClose }: { document: KeptAgeDocument; name: string; onClose: (deleted: boolean) => void }) {
  const [shown, setShown] = useState(false);
  const [state, setState] = useState<"idle" | "confirm" | "deleting" | "deleted">("idle");
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(() => onClose(state === "deleted"));

  async function remove() {
    setState("deleting");
    setError("");
    try {
      await api(`/admin/age/kept/${doc.id}`, { method: "DELETE" });
      setState("deleted");
    } catch (e) {
      setError((e as Error).message);
      setState("idle");
    }
  }

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="age-document-title" onClick={(e) => e.stopPropagation()}>
        <DialogFocus onClose={close} />
        <h2 id="age-document-title">Documento de <UserName name={name} /></h2>
        {state === "deleted" ? (
          <>
            <p className="muted">Listo, la foto se borró. El resultado de la revisión queda.</p>
            <button className="btn btn--primary" onClick={() => close()}>Listo</button>
          </>
        ) : (
          <div className="stack">
            <p className="small">
              <b>{doc.approved ? "Edad verificada" : "Verificación rechazada"}</b>{doc.reviewedAt && ` el ${day(doc.reviewedAt)}`}.
            </p>
            <p className="muted small">La foto lleva tu nombre y cada vez que la abrís queda en el Registro. No hagas capturas ni la reenvíes.</p>
            {shown ? (
              <img className="agecheck__document" src={`/api/admin/age/kept/${doc.id}/photo`} alt="Documento para verificar la edad" draggable={false}
                onError={() => { setShown(false); setError("No pudimos abrir la foto."); }} />
            ) : (
              <button type="button" className="btn" onClick={() => { setError(""); setShown(true); }}>Ver documento</button>
            )}
            {error && <p className="error small" role="alert">{error}</p>}
            {state === "idle" ? (
              <div className="row">
                <button className="btn" onClick={() => close()}>Cerrar</button>
                <button className="btn btn--ghost btn--dangertext" onClick={() => setState("confirm")}>Borrar la foto</button>
              </div>
            ) : (
              <div className="confirm confirm--danger">
                <p>Se borra la foto y <b>no se puede deshacer</b>. El resultado queda.</p>
                <div className="row">
                  <button className="btn" disabled={state === "deleting"} onClick={() => setState("idle")}>Cancelar</button>
                  <button className="btn btn--danger" disabled={state === "deleting"} onClick={() => void remove()}>{state === "deleting" ? "Borrando…" : "Borrar"}</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
