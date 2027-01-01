import { useEffect, useRef, useState } from "react";
import { api, type Author } from "../../api";
import { useMe } from "../../App";
import { EyeIcon } from "../../components/Icons";
import { ReportDialog } from "../../components/ReportDialog";
import { BATCH_MAX, useExplicitDrafts } from "./explicitDrafts";

type Item = {
  id: string; url: string; person: Author | null; score: number | null; checkedAt: string | null; requestedAt: string | null;
  flaggedAt: string | null; flags: number;
};
type Status = "requested" | "flagged" | "marked" | "doubtful";
type Calibration = {
  decisions: number; explicit: number; goal: number;
  current: { threshold: number; tappedWrongly: number; missed: number };
  suggested: { threshold: number; tappedWrongly: number; missed: number };
  doubtful: { from: number; decisions: number; explicit: number; pending: number };
  missedLabels: { label: string; count: number }[];
};

const FILTERS: { id: Status; label: string }[] = [
  { id: "requested", label: "Revisión pedida" },
  { id: "flagged", label: "Avisos de la gente" },
  { id: "marked", label: "Marcadas por el modelo" },
  { id: "doubtful", label: "Dudosas" },
];

const pct = (n: number) => `${Math.round(n * 100)}%`;

const fmt = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "short" });

const EMPTY: Record<Status, string> = {
  requested: "No hay pedidos de revisión.",
  flagged: "Nadie avisó de fotos sin tapar.",
  marked: "No hay fotos marcadas sin revisar.",
  doubtful: "No quedan fotos dudosas.",
};

/**
 * Fotos tapadas (permiso Reportes): corregir al modelo de fotos explícitas. No es un reporte ni una medida: la
 * marca solo tapa la foto a quien eligió no ver fotos explícitas. Lo que decide moderación, el modelo no lo pisa.
 *
 * Se trabaja en tandas, como la revisión de un PR: se marca Sí o No en cada foto, nada sale hasta tocar Mandar, y va
 * todo en un solo pedido. Lo marcado se conserva al cambiar de filtro (ver explicitDrafts.ts).
 */
export function ExplicitReviews() {
  const { me } = useMe();
  const [status, setStatus] = useState<Status>("requested");
  const [items, setItems] = useState<Item[] | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [calibration, setCalibration] = useState<Calibration | null>(null);
  const [drafts, setDrafts] = useExplicitDrafts(me!.user.id);
  const [showAll, setShowAll] = useState(false);
  // Las fotos que ya se destaparon: "Las que faltan" no decide sobre una que nadie miró
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState("");
  const [done, setDone] = useState("");
  const top = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    api<Calibration>("/admin/explicit/calibration").then(setCalibration).catch(() => {});
  }, [version]);

  // Al mandar una tanda (version) la lista se renueva sin vaciar la pantalla
  useEffect(() => {
    const ctrl = new AbortController();
    api<Item[]>(`/admin/explicit?status=${status}`, { signal: ctrl.signal })
      .then((r) => { setItems(r); setError(""); })
      .catch((e) => { if (!ctrl.signal.aborted) setError((e as Error).message); });
    return () => ctrl.abort();
  }, [status, version]);

  // También las que llegan con "Ver todas las fotos" prendido, por ejemplo al cambiar de filtro
  useEffect(() => {
    if (showAll && items) setSeen((s) => new Set([...s, ...items.map((i) => i.id)]));
  }, [showAll, items]);

  function filter(next: Status) {
    if (next === status) return;
    setItems(null);
    setDone("");
    setStatus(next);
  }

  /** Tocar de nuevo la misma respuesta la saca. */
  function mark(id: string, explicit: boolean) {
    setDone("");
    setDrafts(({ [id]: before, ...rest }) => (before === explicit ? rest : { ...rest, [id]: explicit }));
  }

  function markRest(explicit: boolean) {
    setDone("");
    setDrafts((d) => ({ ...Object.fromEntries((items ?? []).filter((i) => seen.has(i.id)).map((i) => [i.id, explicit])), ...d }));
  }

  async function send() {
    setSending(true);
    setSendError("");
    const all = Object.entries(drafts).map(([id, explicit]) => ({ id, explicit }));
    let saved = 0;
    let skipped = 0;
    try {
      for (let i = 0; i < all.length; i += BATCH_MAX) {
        const decisions = all.slice(i, i + BATCH_MAX);
        const r = await api<{ saved: number; skipped: number }>("/admin/explicit", { method: "POST", json: { decisions } });
        saved += r.saved;
        skipped += r.skipped;
        // Cada parte que entró sale de la tanda: si la siguiente falla, se reintenta solo lo que falta
        const sent = new Set(decisions.map((d) => d.id));
        setDrafts((d) => Object.fromEntries(Object.entries(d).filter(([id]) => !sent.has(id))));
        setItems((list) => list?.filter((item) => !sent.has(item.id)) ?? null);
      }
      setDone(`${saved === 1 ? "Se guardó 1 foto" : `Se guardaron ${saved} fotos`}.${skipped ? ` ${skipped === 1 ? "Otra ya no está o ya la decidió" : `Otras ${skipped} ya no están o ya las decidió`} alguien del equipo.` : ""}`);
      // La tanda se manda desde el final de la grilla: vuelve arriba, donde está el resultado y empieza la siguiente
      top.current?.scrollIntoView({ block: "center" });
    } catch (e) {
      setSendError((e as Error).message);
    } finally {
      setSending(false);
      setVersion((v) => v + 1);
    }
  }

  const verdicts = Object.values(drafts);
  const yes = verdicts.filter(Boolean).length;
  const missing = (items ?? []).filter((i) => seen.has(i.id) && !(i.id in drafts)).length;

  return (
    <section aria-label="Fotos tapadas">
      <p className="muted small explicit-reviews__help">
        Un modelo marca las fotos del perfil con genitales o culo al descubierto, para taparlas a quien eligió no verlas. Torsos y ropa interior no cuentan. La marca no sanciona a nadie: acá solo se corrige cuando se equivoca. Si ves algo más grave (parece menor, o está sin consentimiento), tocá Reportar.
      </p>
      <div className="rcard__actions admin__subtabs">
        {FILTERS.map((f) => (
          <button key={f.id} className={`btn btn--small${status === f.id ? " btn--primary" : ""}`} aria-pressed={status === f.id} onClick={() => filter(f.id)}>{f.label}</button>
        ))}
      </div>
      {status === "doubtful" && (
        <p className="muted small explicit-reviews__help">El modelo dudó con estas fotos y no las tapó. Con lo que respondas se decide si conviene que tape más. Si ponés Sí, la foto queda tapada para quien eligió no verlas.</p>
      )}
      {error && <div className="notice notice--error" role="alert">{error}</div>}
      <p ref={top} className="small explicit-reviews__done" role="status">{done}</p>
      {items && items.length === 0 && <div className="empty"><p className="muted">{EMPTY[status]}</p></div>}
      {items && items.length > 0 && (
        <>
          <div className="explicit-reviews__tools">
            <h2>¿Es explícita?</h2>
            <button className="btn btn--small" aria-pressed={showAll} onClick={() => setShowAll((v) => !v)}>{showAll ? "Tapar las fotos" : "Ver todas las fotos"}</button>
            {missing > 0 && (
              <div className="explicit-reviews__rest" role="group" aria-label="Marcar las que ya viste">
                <span className="muted small">{missing === 1 ? "La que ya viste:" : `Las ${missing} que ya viste:`}</span>
                <button className="btn btn--small" disabled={sending} onClick={() => markRest(false)}>No</button>
                <button className="btn btn--small" disabled={sending} onClick={() => markRest(true)}>Sí</button>
              </div>
            )}
          </div>
          <ul className="explicit-reviews__grid">
            {items.map((item) => (
              <ExplicitItem key={item.id} item={item} verdict={drafts[item.id]} showAll={showAll} disabled={sending}
                onReveal={() => setSeen((s) => new Set(s).add(item.id))} onMark={(explicit) => mark(item.id, explicit)} />
            ))}
          </ul>
        </>
      )}
      {calibration && <CalibrationSummary c={calibration} />}
      {verdicts.length > 0 && (
        <div className="explicit-reviews__bar" role="region" aria-label="Tanda sin mandar">
          {sendError && <p className="small explicit-reviews__error" role="alert">{sendError}</p>}
          <p className="small"><b>{verdicts.length === 1 ? "1 marcada" : `${verdicts.length} marcadas`}</b> <span className="muted">{yes} sí · {verdicts.length - yes} no</span></p>
          <button className="btn btn--ghost" disabled={sending} onClick={() => { setSendError(""); setDrafts({}); }}>Borrar</button>
          <button className="btn btn--primary" disabled={sending} onClick={send}>{sending ? "Mandando…" : "Mandar"}</button>
        </div>
      )}
    </section>
  );
}

function ExplicitItem({ item, verdict, showAll, disabled, onReveal, onMark }: {
  item: Item; verdict: boolean | undefined; showAll: boolean; disabled: boolean; onReveal: () => void; onMark: (explicit: boolean) => void;
}) {
  const [revealed, setRevealed] = useState(false);
  // Cuando taparla no alcanza (menor, sin consentimiento, deepfake): un reporte, que va a la cola urgente
  const [reporting, setReporting] = useState(false);
  const shown = showAll || revealed;
  const name = item.person?.name ?? "esta persona";
  const why = item.requestedAt ? `Pedida el ${fmt(item.requestedAt)}`
    : item.flaggedAt ? (item.flags === 1 ? "1 aviso" : `${item.flags} avisos`) : null;
  return (
    <li className={`explicit-reviews__item${verdict === undefined ? "" : " explicit-reviews__item--marked"}`}>
      <div className="explicit-reviews__photo">
        <div className={shown ? "profile__cover-media" : "profile__cover-media profile__cover-media--blur"}>
          <img src={`${item.url}?s=cover`} alt={`Foto de ${name}`} loading="lazy" decoding="async" />
        </div>
        {!shown && <button type="button" className="btn btn--small explicit-reviews__reveal" aria-label={`Ver foto de ${name}`} onClick={() => { setRevealed(true); onReveal(); }}><EyeIcon /> Ver</button>}
      </div>
      <div className="explicit-reviews__answer" role="group" aria-label={`¿Es explícita la foto de ${name}?`}>
        <button className={`btn${verdict === false ? " btn--primary" : ""}`} aria-pressed={verdict === false} disabled={disabled} onClick={() => onMark(false)}>No</button>
        <button className={`btn${verdict === true ? " btn--primary" : ""}`} aria-pressed={verdict === true} disabled={disabled} onClick={() => onMark(true)}>Sí</button>
      </div>
      {/* Sin avatar: suele ser esta misma foto, sin tapar */}
      {item.person && <p className="small explicit-reviews__name"><b>{item.person.name}</b></p>}
      <p className="muted small">{[why, item.score != null && `modelo ${pct(item.score)}`].filter(Boolean).join(" · ")}</p>
      {item.person && (
        <>
          <button className="linkbtn small explicit-reviews__report" aria-label={`Es más grave: reportar la cuenta de ${name}`} onClick={() => setReporting(true)}>Reportar</button>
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
      {(c.doubtful.pending > 0 || c.doubtful.decisions > 0) && (
        <p className="muted small">
          Dudosas (desde {pct(c.doubtful.from)}): {c.doubtful.decisions} decididas, {c.doubtful.explicit} explícitas. {c.doubtful.pending === 0 ? "No falta ninguna." : c.doubtful.pending === 1 ? "Falta 1." : `Faltan ${c.doubtful.pending}.`}
        </p>
      )}
      {c.missedLabels.length > 0 && (
        <p className="muted small">En las que se escaparon, el modelo creyó ver: {c.missedLabels.slice(0, 3).map((l) => `${l.label} (${l.count})`).join(", ")}.</p>
      )}
      <p className="muted small">{ready ? "Ya alcanza para proponer el ajuste en un PR." : "Cada foto que decidís acá suma para ajustar el modelo."}</p>
    </div>
  );
}
