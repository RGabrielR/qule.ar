import { SUGGESTION_KINDS, SUGGESTION_LABELS, SUGGESTION_MAX, SUGGESTION_MIN, type SuggestionKind } from "@mortero/shared/suggestions";
import { useState, type FormEvent } from "react";
import { api } from "../api";
import { BackIcon } from "../components/Icons";
import { usePageTransition } from "../features/navigation/pageTransition";
import { useSectionBack } from "../useSectionBack";

const PLACEHOLDERS: Record<SuggestionKind, string> = {
  error: "Qué estabas haciendo, qué pasó y qué celular usás",
  mejora: "Qué cambiarías y por qué",
  idea: "Qué te gustaría que tenga qule.ar",
};

/** Buzón de sugerencias: errores, mejoras e ideas, sin salir de la app. No se guarda quién lo manda. */
export function SuggestionBox() {
  const enter = usePageTransition();
  const goBack = useSectionBack("/yo");
  const [kind, setKind] = useState<SuggestionKind>("error");
  const [body, setBody] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState("");

  async function send(e: FormEvent) {
    e.preventDefault();
    setState("sending");
    setError("");
    try {
      await api("/suggestions", { method: "POST", json: { kind, body, aiNotice: true } }); // aiNotice: este formulario avisa que la puede leer una IA
      setBody("");
      setState("done");
    } catch (err) {
      setError((err as Error).message);
      setState("idle");
    }
  }

  return (
    <div className="page">
      <header className="topbar topbar--thread">
        <button type="button" className="iconbtn" onClick={goBack} aria-label="Volver a Mi perfil"><BackIcon /></button>
        <h1 className="topbar__title topbar__title--sm">Sugerencias y errores</h1>
      </header>
      <div className={`page__body ${enter}`}>
      {state === "done" ? (
        <div className="empty" role="status">
          <p className="empty__title">¡Gracias!</p>
          <p className="muted">Lo va a leer alguien del equipo.</p>
          <button type="button" className="btn btn--small" onClick={() => setState("idle")}>Mandar otra</button>
        </div>
      ) : (
        <form className="section form" onSubmit={send}>
          <p className="muted">qule.ar la hacemos entre todos. Contanos qué no anda o qué le falta.</p>
          <fieldset className="field">
            <legend>¿De qué se trata?</legend>
            <div className="chips">
              {SUGGESTION_KINDS.map((k) => (
                <button type="button" key={k} className={`chip ${kind === k ? "chip--on" : ""}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{SUGGESTION_LABELS[k]}</button>
              ))}
            </div>
          </fieldset>
          <label className="field">
            <span>Contanos</span>
            <textarea className="input" rows={7} maxLength={SUGGESTION_MAX} placeholder={PLACEHOLDERS[kind]} value={body} onChange={(e) => setBody(e.target.value)} />
          </label>
          <p className="small">La lee el equipo, que puede ayudarse con una IA. No pongas nombres ni datos personales.</p>
          <p className="muted small">
            No guardamos quién lo manda, así que no te podemos responder. Puede publicarse en el foro del proyecto. Para avisar sobre una persona, usá Reportar en su perfil.
          </p>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="btn btn--primary" disabled={state === "sending" || body.trim().length < SUGGESTION_MIN}>{state === "sending" ? "Mandando…" : "Mandar"}</button>
        </form>
      )}
      </div>
    </div>
  );
}
