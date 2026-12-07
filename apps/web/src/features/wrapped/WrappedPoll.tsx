import { useEffect, useState } from "react";
import { WRAPPED, wrappedPhase, type WrappedCategory } from "@mortero/shared/wrapped";
import { api } from "../../api";

/**
 * Los Wrapped de qule.ar, arriba del chat general: una categoría por vez y un toque para votar.
 * Va en el general y no en Gente para no meterse en la navegación de quien no lo usa.
 * Dura 24 horas; los resultados se anuncian en las redes de qule.ar. Se cierra con un toque y no vuelve.
 * El voto es secreto: el servidor guarda que votaste en una categoría, no qué votaste (ver apps/api/src/wrapped.ts).
 */
type State = { edition: string; categories: WrappedCategory[]; voted: string[] };

const closedKey = (edition: string) => `qule:wrapped-${edition}`;

function wasClosed(edition: string) {
  try {
    return localStorage.getItem(closedKey(edition)) === "1";
  } catch {
    return false;
  }
}

export function WrappedPoll() {
  const [state, setState] = useState<State | null>(null);
  const [skipped, setSkipped] = useState<string[]>([]);
  const [closed, setClosed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    // Solo durante las 24 horas de la votación: el resto del año ni se pregunta
    if (wrappedPhase(WRAPPED) !== "open" || wasClosed(WRAPPED.id)) return;
    let alive = true;
    api<Partial<State>>("/wrapped")
      .then((s) => {
        if (!alive || !s.edition || wasClosed(s.edition)) return;
        setState(s as State);
      })
      .catch(() => {});
    return () => { alive = false; };
  }, []);

  if (!state || closed) return null;
  const pending = state.categories.filter((c) => !state.voted.includes(c.id) && !skipped.includes(c.id));
  const current = pending[0];
  const done = state.categories.length - pending.length;

  function close() {
    setClosed(true);
    try {
      localStorage.setItem(closedKey(state!.edition), "1");
    } catch {
      /* sin storage: se oculta solo por ahora */
    }
  }

  async function vote(categoryId: string, optionId: string) {
    setBusy(true);
    setError("");
    try {
      await api("/wrapped/vote", { method: "POST", json: { categoryId, optionId } });
      setState((s) => (s ? { ...s, voted: [...s.voted, categoryId] } : s));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="notice wrapped" aria-labelledby="wrapped-title">
      <div className="wrapped__text">
        <p id="wrapped-title"><b>Los Wrapped de qule.ar</b></p>
        {current ? (
          <>
            <p className="muted small">Votá lo mejor del año. Tenés 24 horas y el voto es secreto. · {done + 1} de {state.categories.length}</p>
            <fieldset className="wrapped__category">
              <legend>{current.title}</legend>
              <div className="chips">
                {current.options.map((o) => (
                  <button key={o.id} type="button" className="chip wrapped__option" disabled={busy} onClick={() => vote(current.id, o.id)}>
                    <span>{o.label}</span>
                    {o.by && <span className="wrapped__by">{o.by}</span>}
                  </button>
                ))}
              </div>
            </fieldset>
            {error && <p className="error small" role="alert">{error}</p>}
            <div className="wrapped__actions">
              <button type="button" className="linkbtn small muted" disabled={busy} onClick={() => setSkipped([...skipped, current.id])}>Saltear</button>
              <button type="button" className="linkbtn small muted" onClick={close}>Cerrar</button>
            </div>
          </>
        ) : (
          <>
            <p className="muted small" role="status">¡Gracias por votar! Los resultados los anunciamos en las redes de qule.ar.</p>
            <div className="wrapped__actions">
              <button type="button" className="linkbtn small muted" onClick={close}>Cerrar</button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
