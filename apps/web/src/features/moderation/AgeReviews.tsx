import { useEffect, useState } from "react";
import { api, type Author } from "../../api";
import { Avatar } from "../../components/Avatar";
import { UserName } from "../../components/UserName";
import { AgeAccesses } from "./AgeAccesses";

type Item = {
  id: string; person: Author; submittedAt: string; suspendedAt: string; suspendReason: string | null;
  attempts: number; suspendedByMe: boolean; othersCanReview: boolean;
};

const REJECT_TEXT = "Con esa foto no pudimos confirmar tu edad. Fijate que se vean bien tu foto y tu fecha de nacimiento.";
const fmt = (iso: string) => new Date(iso).toLocaleString("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** Verificar edad: los documentos que mandaron personas suspendidas por parecer menores. Al decidir, la foto queda en la cuenta (ver AgeDocumentDialog). */
export function AgeReviews({ onDecided }: { onDecided: () => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [opened, setOpened] = useState(0);

  useEffect(() => {
    let alive = true;
    api<Item[]>("/admin/age").then((r) => { if (alive) setItems(r); }).catch((e) => { if (alive) setError((e as Error).message); });
    return () => { alive = false; };
  }, [version]);

  return (
    <section aria-label="Verificar edad">
      <p className="muted small explicit-reviews__help">
        Mirá que la persona de la foto tenga 18 años o más según la fecha de nacimiento. No hace falta que el nombre coincida. No hagas capturas ni copies los datos:
        la foto lleva tu nombre y cada vez que la abrís queda anotado abajo, en Últimos accesos. Después de decidir, solo la ve la administración general.
      </p>
      {error && <div className="notice notice--error" role="alert">{error}</div>}
      {items && items.length === 0 && <div className="empty"><p className="muted">No hay verificaciones pendientes.</p></div>}
      {items && items.length > 0 && (
        <ul className="reports">
          {items.map((item) => <AgeItem key={item.id} item={item} onOpened={() => setOpened((n) => n + 1)} onDecided={() => { setVersion((v) => v + 1); onDecided(); }} />)}
        </ul>
      )}
      <AgeAccesses version={opened} />
    </section>
  );
}

function AgeItem({ item, onOpened, onDecided }: { item: Item; onOpened: () => void; onDecided: () => void }) {
  const [shown, setShown] = useState(false);
  const [seen, setSeen] = useState(false);
  const [mode, setMode] = useState<"approve" | "reject" | null>(null);
  const [lift, setLift] = useState(true);
  const [response, setResponse] = useState(REJECT_TEXT);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const blocked = item.suspendedByMe && item.othersCanReview;

  async function decide() {
    setBusy(true);
    setError("");
    try {
      await api(`/admin/age/${item.id}/decide`, {
        method: "POST", json: mode === "approve" ? { decision: "approve", lift } : { decision: "reject", response },
      });
      onDecided();
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <li className="rcard">
      <div className="rcard__who">
        <Avatar src={item.person.photo} name={item.person.name} size={40} />
        <span>
          <b><UserName name={item.person.name} /></b> <span className="muted">dice tener {item.person.age}</span>
          <span className="muted small rcard__count">La mandó el {fmt(item.submittedAt)}{item.attempts > 1 && ` · intento ${item.attempts}`}</span>
        </span>
      </div>
      {item.suspendReason && <p className="small"><b>Motivo de la suspensión:</b> {item.suspendReason}</p>}
      {blocked ? (
        <p className="small">Esta suspensión la hiciste vos, así que la revisa otra persona del equipo.</p>
      ) : (
        <>
          {shown ? (
            <img className="agecheck__document" src={`/api/admin/age/${item.id}/photo`} alt="Documento para verificar la edad" draggable={false}
              onLoad={() => { setSeen(true); onOpened(); }} onError={() => { setShown(false); setError("No pudimos abrir la foto."); }} />
          ) : (
            <div className="rcard__actions"><button type="button" className="btn btn--small" onClick={() => { setError(""); setShown(true); }}>Ver documento</button></div>
          )}
          {seen && !mode && (
            <div className="rcard__actions">
              <button type="button" className="btn btn--small" onClick={() => setMode("reject")}>Rechazar</button>
              <button type="button" className="btn btn--small btn--primary" onClick={() => setMode("approve")}>Aprobar</button>
            </div>
          )}
          {mode === "approve" && (
            <label className="field field--inline">
              <input type="checkbox" checked={lift} disabled={busy} onChange={(e) => setLift(e.target.checked)} />
              <span>Reactivar la cuenta. Destildalo si la suspensión también fue por otra cosa, por ejemplo por buscar a menores.</span>
            </label>
          )}
          {mode === "reject" && (
            <label className="field">
              <span>Respuesta (la persona la va a leer)</span>
              <textarea className="input" rows={3} maxLength={500} value={response} disabled={busy} onChange={(e) => setResponse(e.target.value)} />
            </label>
          )}
          {mode && (
            <div className="rcard__actions">
              <button type="button" className="btn btn--small" disabled={busy} onClick={() => setMode(null)}>Cancelar</button>
              <button type="button" className={`btn btn--small ${mode === "approve" ? "btn--primary" : "btn--danger"}`}
                disabled={busy || (mode === "reject" && response.trim().length < 10)} onClick={decide}>
                {busy ? "Guardando…" : mode === "reject" ? "Rechazar y responder" : lift ? "Aprobar y reactivar" : "Aprobar sin reactivar"}
              </button>
            </div>
          )}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </li>
  );
}
