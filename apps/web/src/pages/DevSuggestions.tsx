import { SUGGESTION_LABELS } from "@mortero/shared/suggestions";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { api } from "../api";
import { useMe } from "../App";
import { copyText } from "../features/chat/copyText";
import { DevAccess } from "../features/suggestions/DevAccess";
import { DevPage } from "../features/suggestions/DevPage";
import { prLine, stateLabel, type DevSuggestion } from "../features/suggestions/devSuggestions";

/** Sección para devs: las sugerencias que el equipo revisó y pasó para programar. */
export function DevSuggestions() {
  const { me } = useMe();
  const [data, setData] = useState<{ open: DevSuggestion[]; done: DevSuggestion[] } | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ open: DevSuggestion[]; done: DevSuggestion[] }>("/devs/suggestions").then(setData).catch((e) => setError((e as Error).message));
  }, []);

  const free = data?.open.filter((s) => !s.assignee) ?? [];
  const taken = data?.open.filter((s) => s.assignee) ?? [];

  return (
    <DevPage title="Para devs" parent="/yo">
      <p className="muted small page-note">Las sugerencias que ya revisó el equipo. Tomá una, y poné su link en la descripción del PR: lo abre solo el equipo.</p>
      {error && <p className="notice notice--error" role="alert">{error}</p>}
      {data && data.open.length === 0 && <div className="empty"><p className="muted">No hay sugerencias para hacer.</p></div>}
      <List title="Para hacer" items={free} />
      <List title="En curso" items={taken} />
      <List title="Hechas" items={data?.done ?? []} />
      {me?.user.access.includes("dev") && <DevAccess />}
    </DevPage>
  );
}

function List({ title, items }: { title: string; items: DevSuggestion[] }) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title}>
      <h2 className="section__title section__title--tight page-note">{title}</h2>
      <ul className="reports">
        {items.map((s) => (
          <li key={s.id}>
            <Link to={`/devs/${s.id}`} className="rcard suggestion__link">
              <span className="rcard__pills"><span className="pill">{SUGGESTION_LABELS[s.kind]}</span></span>
              <span className="suggestion__title">{s.title}</span>
              {s.assignee && <span className="muted small">{stateLabel(s)}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Una sugerencia: a donde lleva el link de la descripción del PR. */
export function DevSuggestionPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { me } = useMe();
  const access = me?.user.access ?? [];
  const manages = access.includes("suggestions");
  const [item, setItem] = useState<DevSuggestion | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    try {
      setItem(await api<DevSuggestion>(`/devs/suggestions/${id}`));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [id]);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError((e as Error).message);
      // Otra persona pudo tomarla recién: se muestra cómo quedó
      const now = await api<DevSuggestion>(`/devs/suggestions/${id}`).catch(() => null);
      if (now) setItem(now);
    } finally {
      setBusy(false);
    }
  }
  const change = (action: "take" | "release" | "done") => run(async () => setItem(await api<DevSuggestion>(`/devs/suggestions/${id}/${action}`, { method: "POST" })));

  const mayChange = item && (item.mine || manages);
  return (
    <DevPage title="Sugerencia" parent="/devs">
      <div className="section stack">
        {error && <p className="error" role="alert">{error}</p>}
        {item && (
          <article className="rcard">
            <div className="rcard__head">
              <span className="rcard__pills"><span className="pill">{SUGGESTION_LABELS[item.kind]}</span></span>
              <span className="muted small">{stateLabel(item)}</span>
            </div>
            <h2 className="suggestion__title">{item.title}</h2>
            <p className="suggestion__body">{item.body}</p>
            <div className="rcard__actions">
              {!item.assignee && !item.doneAt && access.includes("dev") && <button type="button" className="btn btn--small btn--primary" disabled={busy} onClick={() => change("take")}>La hago yo</button>}
              {item.assignee && !item.doneAt && mayChange && <button type="button" className="btn btn--small btn--primary" disabled={busy} onClick={() => change("done")}>Ya está hecha</button>}
              {item.assignee && !item.doneAt && mayChange && <button type="button" className="btn btn--small" disabled={busy} onClick={() => change("release")}>Dejarla libre</button>}
              {item.doneAt && mayChange && <button type="button" className="btn btn--small" disabled={busy} onClick={() => change("release")}>Falta algo: reabrirla</button>}
              <button type="button" className="btn btn--small" onClick={() => void run(async () => { if (!(await copyText(prLine(item.id)))) throw new Error("No se pudo copiar. El link es la dirección de esta página."); setCopied(true); })}>{copied ? "Copiado" : "Copiar link para el PR"}</button>
            </div>
            {manages && (
              <div className="rcard__actions">
                {deleting ? (
                  <>
                    <button type="button" className="btn btn--small" onClick={() => setDeleting(false)}>Cancelar</button>
                    <button type="button" className="btn btn--small btn--danger" disabled={busy} onClick={() => run(async () => { await api(`/devs/suggestions/${id}`, { method: "DELETE" }); nav("/devs", { replace: true }); })}>Borrarla del todo</button>
                  </>
                ) : <button type="button" className="linkbtn small" onClick={() => setDeleting(true)}>Borrar la sugerencia</button>}
              </div>
            )}
          </article>
        )}
      </div>
    </DevPage>
  );
}
