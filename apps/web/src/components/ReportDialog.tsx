import { isMinorReason, reasonLabel } from "@mortero/shared/reports";
import { useEffect, useState } from "react";
import { api, upload } from "../api";
import { UserName } from "./UserName";
import { REPORT_DETAILS_MAX, reportDetailsMin, REPORT_REASONS, URGENT_REASONS } from "../options";
import { ModalSheet } from "./ModalSheet";

type Props = {
  // Se reporta a una persona (userId) o a un grupo (groupId)
  userId?: string;
  groupId?: string;
  name: string;
  messageId?: string;
  messageKind?: "group" | "dm" | "story";
  /** Texto con el que arranca el detalle (por ejemplo, desde Moderación, qué foto se está reportando). */
  initialDetails?: string;
  onClose: () => void;
};

export function ReportDialog({ userId, groupId, name, messageId, messageKind, initialDetails = "", onClose }: Props) {
  const [reason, setReason] = useState<string>("");
  const [details, setDetails] = useState(initialDetails);
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");

  const [capturesEnabled, setCapturesEnabled] = useState(false);
  const [capture, setCapture] = useState<File | null>(null);
  const [error, setError] = useState("");
  const text = details.trim();
  const min = reportDetailsMin(reason);
  const missing = min - text.length;
  const story = messageKind === "story";
  const showCapture = capturesEnabled && Boolean(userId) && !groupId && Boolean(reason) && !isMinorReason(reason);

  useEffect(() => {
    if (!userId || groupId) return;
    const controller = new AbortController();
    void api<{ reportCapture: boolean }>("/config", { signal: controller.signal })
      .then(({ reportCapture }) => setCapturesEnabled(reportCapture)).catch(() => {});
    return () => controller.abort();
  }, [groupId, userId]);

  async function send() {
    setState("sending");
    setError("");
    try {
      const report = { userId, groupId, reason, details: text, messageId, messageKind };
      if (showCapture && capture) {
        await upload("/reports", capture, Object.fromEntries(Object.entries(report).filter((entry): entry is [string, string] => entry[1] !== undefined)));
      } else {
        await api("/reports", { method: "POST", json: report });
      }
      setState("done");
    } catch (e) {
      setError((e as Error).message);
      setState("error");
    }
  }

  return (
    <ModalSheet labelledBy="report-title" sheetClassName="sheet--list report-dialog" onClose={onClose}>
      {(close) => state === "done" ? (
        <>
          <h2 id="report-title">Gracias por avisar</h2>
          <p className="muted">
            Vamos a revisar el reporte.{groupId ? " Si sos parte del grupo, también podés salir." : <> Si te hace sentir mejor, también podés bloquear a <UserName name={name} />.</>}
          </p>
          <button type="button" className="btn btn--primary" onClick={() => close()}>Listo</button>
        </>
      ) : (
        <>
          <h2 id="report-title">
            Reportar {groupId ? "el grupo " : story ? "una historia de " : messageId ? "mensaje de " : "a "}
            <UserName name={name} />
          </h2>
          <div className="chips">
            {REPORT_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                className={`chip ${reason === r ? "chip--on" : ""}`}
                aria-pressed={reason === r}
                disabled={state === "sending"}
                onClick={() => { setReason(r); if (isMinorReason(r)) setCapture(null); }}
              >
                {reasonLabel(r)}
              </button>
            ))}
          </div>
          {URGENT_REASONS.includes(reason) && (
            <p className="report-urgent small">
              Esto lo revisamos primero. Si alguien está en peligro ahora, llamá al 911. Si es contenido íntimo tuyo
              compartido sin tu permiso, {story
                ? "guardá una captura o no la borres de tu teléfono: puede servirte más adelante."
                : "no lo borres de tus chats: puede servirte más adelante."}
            </p>
          )}
          {isMinorReason(reason) && <p className="small">Si viste imágenes, no las guardes ni las reenvíes: contanos dónde las viste.</p>}
          <label className="field">
            <span>Contanos qué pasó</span>
            <textarea
              className="input"
              rows={4}
              maxLength={REPORT_DETAILS_MAX}
              value={details}
              aria-describedby="report-details-hint"
              onChange={(e) => setDetails(e.target.value)}
            />
            <span id="report-details-hint">
              {missing > 0
                ? text ? `${missing === 1 ? "Falta 1 carácter" : `Faltan ${missing} caracteres`}.` : `Al menos ${min} caracteres: qué hizo, dónde y cuándo. Nos ayuda a decidir bien.`
                : "Gracias, con esto lo podemos revisar mejor."}
            </span>
          </label>
          {showCapture && (
            <label className="field">
              <span>Adjuntá una captura (opcional)</span>
              <input className="input" type="file" accept="image/jpeg,image/png,image/webp" disabled={state === "sending"}
                onChange={(e) => setCapture(e.target.files?.[0] ?? null)} />
              <span>Solo la ve el equipo autorizado de Moderación. Si no querés que se sepa quién reporta, tapá tu nombre antes.</span>
            </label>
          )}
          {state === "error" && <p className="error" role="alert">{error || "No se pudo mandar el reporte. Probá de nuevo."}</p>}
          <div className="row">
            <button type="button" className="btn" onClick={() => close()}>Cancelar</button>
            <button type="button" className="btn btn--danger" disabled={!reason || missing > 0 || state === "sending"} onClick={send}>
              {state === "sending" ? "Mandando…" : "Reportar"}
            </button>
          </div>
        </>
      )}
    </ModalSheet>
  );
}
