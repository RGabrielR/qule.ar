import { useEffect, useState } from "react";
import { api, ApiError } from "../../api";
import { UserName } from "../../components/UserName";
import { DialogFocus } from "../../components/DialogFocus";
import { useSheetExit } from "../../components/useSheetExit";
import { AgeAccesses } from "./AgeAccesses";

export type KeptAgeDocument = { id: string; approved: boolean; reviewedAt: string | null };

const day = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });

/** El documento con el que alguien verificó su edad, ya revisado. Solo la administración general. */
export function AgeDocumentDialog({ document: doc, userId, name, onClose }: { document: KeptAgeDocument; userId: string; name: string; onClose: (deleted: boolean) => void }) {
  const [reason, setReason] = useState("");
  const [opening, setOpening] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [opened, setOpened] = useState(0);
  const [state, setState] = useState<"idle" | "confirm" | "deleting" | "deleted">("idle");
  const [error, setError] = useState("");
  const { close, backdrop } = useSheetExit(() => onClose(state === "deleted"));

  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);

  async function open() {
    setOpening(true);
    setError("");
    try {
      const res = await fetch(`/api/admin/age/kept/${doc.id}/photo`, {
        method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify({ reason: reason.trim() }),
      });
      if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? "No pudimos abrir la foto.");
      setPhoto(URL.createObjectURL(await res.blob()));
      setOpened((n) => n + 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "No pudimos abrir la foto.");
    } finally {
      setOpening(false);
    }
  }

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
            <p className="muted small">La foto lleva tu nombre y cada vez que la abrís queda anotado, con el motivo. No hagas capturas ni la reenvíes.</p>
            {photo ? (
              <img className="agecheck__document" src={photo} alt="Documento para verificar la edad" draggable={false} />
            ) : (
              <>
                <label className="field">
                  <span>Para qué la abrís</span>
                  <textarea className="input" rows={2} maxLength={300} value={reason} disabled={opening} onChange={(e) => setReason(e.target.value)} />
                </label>
                <button type="button" className="btn" disabled={opening || reason.trim().length < 10} onClick={() => void open()}>
                  {opening ? "Abriendo…" : "Ver documento"}
                </button>
              </>
            )}
            <AgeAccesses userId={userId} version={opened} />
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
