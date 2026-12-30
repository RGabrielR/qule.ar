import { SUGGESTION_LABELS, SUGGESTION_MAX, SUGGESTION_MIN, SUGGESTION_TITLE_MAX, type SuggestionKind } from "@mortero/shared/suggestions";
import { useCallback, useEffect, useState } from "react";
import { api } from "../../api";

type Pending = { id: string; kind: SuggestionKind; body: string; createdAt: string };
type Data = { pending: Pending[]; total: number; canManage: boolean; published: { id: string; title: string; url: string }[]; githubReady: boolean };

const fmt = (iso: string) => new Date(iso).toLocaleString("es-AR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

const PAGE = 50;

/** El buzón de sugerencias. Lo lee todo el equipo; con el permiso Sugerencias, además se publica en GitHub o se descarta. */
export function SuggestionDesk() {
  const [data, setData] = useState<Data | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/admin/suggestions?limit=${limit}`));
      setError("");
    } catch (e) {
      setError((e as Error).message);
    }
  }, [limit]);

  useEffect(() => { void load(); }, [load]);

  return (
    <section aria-label="Sugerencias">
      <p className="muted small page-note">
        Nadie sabe quién las mandó. {data && !data.canManage
          ? "No las compartas fuera del equipo: pueden tener nombres, teléfonos o una falla de seguridad."
          : "Al publicarlas quedan en el foro público del proyecto: antes sacá nombres, teléfonos y cualquier dato de una persona. Si cuentan una falla de seguridad, no la publiques."}
      </p>
      {data?.canManage && !data.githubReady && <p className="notice notice--info">Para publicar falta configurar GitHub en el servidor (docs/DEPLOY.md).</p>}
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      {data?.pending.length === 0 && <div className="empty"><p className="muted">No hay sugerencias para revisar.</p></div>}
      {data && data.pending.length > 0 && (
        <ul className="reports">
          {data.pending.map((s) => <Item key={s.id} item={s} canManage={data.canManage} canPublish={data.githubReady} onDone={load} />)}
        </ul>
      )}
      {data && data.total > data.pending.length && (
        <div className="center">
          <button type="button" className="btn" onClick={() => setLimit(data.pending.length + PAGE)}>Ver más ({data.total - data.pending.length})</button>
        </div>
      )}
      {data && data.published.length > 0 && (
        <div className="section">
          <h2 className="section__title">Publicadas</h2>
          <ul className="stack">
            {data.published.map((s) => <li key={s.id}><a href={s.url} target="_blank" rel="noopener noreferrer">{s.title}</a></li>)}
          </ul>
        </div>
      )}
    </section>
  );
}

function Item({ item, canManage, canPublish, onDone }: { item: Pending; canManage: boolean; canPublish: boolean; onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<"read" | "publish" | "discard">("read");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState(item.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      await onDone();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rcard">
      <div className="rcard__head">
        <span className="rcard__pills"><span className="pill pill--reason">{SUGGESTION_LABELS[item.kind]}</span></span>
        <time className="muted small" dateTime={item.createdAt}>{fmt(item.createdAt)}</time>
      </div>
      {mode === "publish" ? (
        <form className="form" onSubmit={(e) => { e.preventDefault(); void run(() => api(`/admin/suggestions/${item.id}/publish`, { method: "POST", json: { title, body } })); }}>
          <label className="field"><span>Título</span><input className="input" value={title} maxLength={SUGGESTION_TITLE_MAX} onChange={(e) => setTitle(e.target.value)} /></label>
          <label className="field"><span>Texto que se publica</span><textarea className="input" rows={6} value={body} maxLength={SUGGESTION_MAX} onChange={(e) => setBody(e.target.value)} /></label>
          <div className="rcard__actions">
            <button type="button" className="btn btn--small" onClick={() => setMode("read")}>Cancelar</button>
            <button className="btn btn--small btn--primary" disabled={busy || title.trim().length < 5 || body.trim().length < SUGGESTION_MIN}>{busy ? "Publicando…" : "Publicar en GitHub"}</button>
          </div>
        </form>
      ) : (
        <>
          <p className="suggestion__body">{item.body}</p>
          {canManage && <div className="rcard__actions">
            {mode === "discard" ? (
              <>
                <button className="btn btn--small" onClick={() => setMode("read")}>Cancelar</button>
                <button className="btn btn--small btn--danger" disabled={busy} onClick={() => run(() => api(`/admin/suggestions/${item.id}`, { method: "DELETE" }))}>Borrarla del todo</button>
              </>
            ) : (
              <>
                <button className="btn btn--small" onClick={() => setMode("discard")}>Descartar</button>
                <button className="btn btn--small btn--primary" disabled={!canPublish} onClick={() => setMode("publish")}>Revisar y publicar</button>
              </>
            )}
          </div>}
        </>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </li>
  );
}
