import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";
import { UserName } from "../../components/UserName";

type Hold = {
  id: string;
  userId: string;
  name: string;
  source: "report" | "manual";
  reason: string;
  reports: number;
  createdAt: string;
  accountDeletedAt: string | null;
  expiresAt: string;
};

const day = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short", year: "numeric" });

/** Datos conservados por un posible delito: qué casos hay y hasta cuándo. Los datos no se ven acá. */
export function LegalHolds() {
  const [holds, setHolds] = useState<Hold[] | null>(null);
  const [releasing, setReleasing] = useState<string | null>(null);
  const [extending, setExtending] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [caseNumber, setCaseNumber] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => api<Hold[]>("/admin/holds").then(setHolds).catch((e) => setError((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);

  async function act(id: string, action: "extend" | "release") {
    setBusy(true);
    setError("");
    try {
      await api(`/admin/holds/${id}/${action}`, { method: "POST", ...(action === "extend" ? { json: { reason: reason.trim(), caseNumber: caseNumber.trim() } } : {}) });
      setReleasing(null);
      setExtending(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function startExtending(id: string) {
    setError("");
    setReason("");
    setCaseNumber("");
    setExtending(id);
  }

  return (
    <div className="stack admin__team">
      <p className="muted small">
        Datos que guardamos por un posible delito, aunque la cuenta se borre. Acá no se pueden ver: si los pide la justicia, los saca quien
        administra el servidor con el ID del caso. Al vencer se borran solos. Para sumar uno, buscá a la persona en Personas.
      </p>
      {error && <p className="error" role="alert">{error}</p>}
      {holds && (holds.length === 0 ? <p className="muted">No hay datos conservados.</p> : (
        <ul className="reports" aria-label="Datos conservados">
          {holds.map((h) => (
            <li key={h.id} className="rcard">
              <b><UserName name={h.name} /></b>
              <p className="rcard__details">{h.reason}</p>
              <p className="muted small">
                Desde el {day(h.createdAt)}. Se borra el {day(h.expiresAt)}.{" "}
                {h.accountDeletedAt ? `La cuenta se borró el ${day(h.accountDeletedAt)}.` : h.source === "report" ? "La cuenta está suspendida: si vuelve, la copia se borra." : "La cuenta sigue abierta."}
              </p>
              <p className="muted small">Caso <code>{h.id}</code></p>
              {releasing === h.id ? (
                <div className="confirm confirm--danger">
                  <p>Se borra la copia y <b>no se puede deshacer</b>.</p>
                  <div className="row">
                    <button className="btn" onClick={() => setReleasing(null)}>Cancelar</button>
                    <button className="btn btn--danger" disabled={busy} onClick={() => void act(h.id, "release")}>Borrar la copia</button>
                  </div>
                </div>
              ) : extending === h.id ? (
                <div className="confirm stack">
                  <p>Solo si hay una denuncia, un reclamo o un pedido de una autoridad. Queda en el Registro.</p>
                  <label className="field">
                    <span>Por qué hace falta</span>
                    <textarea className="input" rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Número de causa o de pedido (si hay)</span>
                    <input className="input" value={caseNumber} maxLength={100} onChange={(e) => setCaseNumber(e.target.value)} autoCapitalize="off" autoCorrect="off" />
                    <span className="muted small">Hace falta para pasar los 3 años.</span>
                  </label>
                  <div className="row">
                    <button className="btn" onClick={() => setExtending(null)}>Cancelar</button>
                    <button className="btn btn--primary" disabled={busy || reason.trim().length < 10} onClick={() => void act(h.id, "extend")}>Extender</button>
                  </div>
                </div>
              ) : (
                <div className="rcard__actions">
                  <button className="btn btn--small" disabled={busy} onClick={() => startExtending(h.id)}>Extender un año</button>
                  {h.source === "manual" && <button className="btn btn--small btn--ghost btn--dangertext" onClick={() => setReleasing(h.id)}>Dejar de conservar</button>}
                </div>
              )}
              {h.source === "report" && <p className="muted small">{h.reports === 1 ? "Depende de un reporte: si se descarta, se borra." : `Depende de ${h.reports} reportes: si se descartan todos, se borra.`}</p>}
            </li>
          ))}
        </ul>
      ))}
    </div>
  );
}
