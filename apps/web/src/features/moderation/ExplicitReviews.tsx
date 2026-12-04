import { useEffect, useState } from "react";
import { api, type Author } from "../../api";
import { ExplicitVeil } from "../explicit/ExplicitVeil";
import { ReportDialog } from "../../components/ReportDialog";

type Item = {
  id: string; url: string; person: Author | null; score: number | null; checkedAt: string | null; requestedAt: string | null;
  flaggedAt: string | null; flags: number;
};
type Status = "requested" | "flagged" | "marked";
type Calibration = {
  decisions: number; explicit: number; goal: number;
  current: { threshold: number; tappedWrongly: number; missed: number };
  suggested: { threshold: number; tappedWrongly: number; missed: number };
  missedLabels: { label: string; count: number }[];
};

const FILTERS: { id: Status; label: string }[] = [
  { id: "requested", label: "Revisión pedida" },
  { id: "flagged", label: "Avisos de la gente" },
  { id: "marked", label: "Marcadas por el modelo" },
];

const pct = (n: number) => `${Math.round(n * 100)}%`;

const fmt = (iso: string) => new Date(iso).toLocaleString("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/**
 * Fotos tapadas (permiso Reportes): corregir al modelo de fotos explícitas. No es un reporte ni una medida: la
 * marca solo tapa la foto a quien eligió no ver fotos explícitas. Lo que decide moderación, el modelo no lo pisa.
 */
export function ExplicitReviews() {
  const [status, setStatus] = useState<Status>("requested");
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [calibration, setCalibration] = useState<Calibration | null>(null);

  useEffect(() => {
    api<Calibration>("/admin/explicit/calibration").then(setCalibration).catch(() => {});
  }, [version]);

  useEffect(() => {
    const ctrl = new AbortController();
    setItems(null);
    api<Item[]>(`/admin/explicit?status=${status}`, { signal: ctrl.signal })
      .then((r) => { setItems(r); setError(""); })
      .catch((e) => { if (!ctrl.signal.aborted) setError((e as Error).message); });
    return () => ctrl.abort();
  }, [status, version]);

  async function decide(id: string, explicit: boolean) {
    setError("");
    try {
      await api(`/admin/explicit/${id}`, { method: "POST", json: { explicit } });
      setVersion((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section aria-label="Fotos tapadas">
      <p className="muted small explicit-reviews__help">
        Un modelo marca las fotos del perfil con genitales o culo al descubierto, para taparlas a quien eligió no verlas. Torsos y ropa interior no cuentan. La marca no sanciona a nadie: acá solo se corrige cuando se equivoca.
      </p>
      <div className="rcard__actions admin__subtabs">
        {FILTERS.map((f) => (
          <button key={f.id} className={`btn btn--small${status === f.id ? " btn--primary" : ""}`} aria-pressed={status === f.id} onClick={() => setStatus(f.id)}>{f.label}</button>
        ))}
      </div>
      {calibration && <CalibrationSummary c={calibration} />}
      {error && <div className="notice notice--error" role="alert">{error}</div>}
      {items && items.length === 0 && (
        <div className="empty"><p className="muted">{status === "requested" ? "No hay pedidos de revisión." : status === "flagged" ? "Nadie avisó de fotos sin tapar." : "No hay fotos marcadas sin revisar."}</p></div>
      )}
      {items && items.length > 0 && (
        <ul className="reports">
          {items.map((item) => <ExplicitItem key={item.id} item={item} onDecide={(explicit) => decide(item.id, explicit)} />)}
        </ul>
      )}
    </section>
  );
}

function ExplicitItem({ item, onDecide }: { item: Item; onDecide: (explicit: boolean) => void }) {
  const [shown, setShown] = useState(false);
  // Cuando taparla no alcanza (menor, sin consentimiento, deepfake): un reporte, que va a la cola urgente
  const [reporting, setReporting] = useState(false);
  return (
    <li className="rcard">
      <div className="explicit-reviews__photo">
        <div className={shown ? "profile__cover-media" : "profile__cover-media profile__cover-media--blur"}>
          <img src={`${item.url}?s=cover`} alt={item.person ? `Foto de ${item.person.name}` : "Foto"} />
        </div>
        {!shown && <ExplicitVeil onReveal={() => setShown(true)} />}
      </div>
      {item.person && (
        // Sin avatar: suele ser esta misma foto, sin tapar
        <p><b>{item.person.name}</b></p>
      )}
      <p className="muted small">
        {item.requestedAt ? `Pidió revisión el ${fmt(item.requestedAt)}`
          : item.flaggedAt ? `${item.flags === 1 ? "1 persona avisó" : `${item.flags} personas avisaron`} que debería estar tapada`
          : item.checkedAt ? `Marcada el ${fmt(item.checkedAt)}` : null}
        {item.score != null && ` · el modelo estaba ${Math.round(item.score * 100)}% seguro`}
      </p>
      <div className="row">
        <button className="btn btn--small" onClick={() => onDecide(false)}>No es explícita</button>
        <button className="btn btn--small btn--ghost" onClick={() => onDecide(true)}>{item.flaggedAt && !item.requestedAt ? "Sí, taparla" : "Sí, dejarla tapada"}</button>
      </div>
      {item.person && (
        <>
          <button className="linkbtn small" onClick={() => setReporting(true)}>Es más grave: reportar la cuenta</button>
          {reporting && (
            <ReportDialog
              userId={item.person.id}
              name={item.person.name}
              initialDetails={`Desde Fotos tapadas: foto ${item.id}`}
              onClose={() => setReporting(false)}
            />
          )}
        </>
      )}
    </li>
  );
}

/**
 * Cada decisión de esta pestaña le enseña al equipo cuánto se equivoca el modelo. Con unas `goal` decisiones se
 * abre un PR que ajusta el puntaje mínimo (ver docs/MODERACION.md, "Calibrar el modelo").
 */
function CalibrationSummary({ c }: { c: Calibration }) {
  const ready = c.decisions >= c.goal;
  const changes = c.suggested.threshold !== c.current.threshold;
  return (
    <div className="rcard explicit-reviews__calibration" aria-label="Calibración del modelo">
      <p><b>Calibración del modelo</b> <span className="muted small">· {c.decisions} de {c.goal} decisiones</span></p>
      <progress max={c.goal} value={Math.min(c.decisions, c.goal)} aria-label="Decisiones para calibrar" />
      {c.decisions > 0 && (
        <p className="muted small">
          Con el puntaje mínimo de ahora ({pct(c.current.threshold)}): {c.current.tappedWrongly} tapadas de más y {c.current.missed} que se escaparon.
          {changes && ` Con ${pct(c.suggested.threshold)} serían ${c.suggested.tappedWrongly} y ${c.suggested.missed}.`}
        </p>
      )}
      {c.missedLabels.length > 0 && (
        <p className="muted small">En las que se escaparon, el modelo creyó ver: {c.missedLabels.slice(0, 3).map((l) => `${l.label} (${l.count})`).join(", ")}.</p>
      )}
      <p className="muted small">{ready ? "Ya alcanza para proponer el ajuste en un PR." : "Cada foto que decidís acá suma para ajustar el modelo."}</p>
    </div>
  );
}
