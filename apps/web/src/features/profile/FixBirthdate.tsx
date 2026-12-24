import { MAX_AGE } from "@mortero/shared/age";
import { useState } from "react";
import { api } from "../../api";
import { yearsAgo } from "./birthdate";

/** Para cuentas viejas que se registraron con el año mal (más de 99 años): pueden corregir la fecha una sola vez. */
export function FixBirthdate({ onDone }: { onDone: () => Promise<unknown> }) {
  const [birthdate, setBirthdate] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await api("/me/birthdate", { method: "PUT", json: { birthdate } });
      await onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section" aria-labelledby="fix-birthdate">
      <h2 id="fix-birthdate" className="section__title">Corregí tu edad</h2>
      <form className="form" onSubmit={save}>
        <p className="muted small">El año de nacimiento con el que te registraste no puede ser. Poné tu fecha verdadera: se corrige una sola vez.</p>
        <label className="field">
          <span>Fecha de nacimiento</span>
          {/* Sin tope de 18: si alguien pone que es menor, lo tiene que saber Moderación (ver /me/birthdate en el API) */}
          <input className="input" type="date" required min={yearsAgo(MAX_AGE + 1)} max={yearsAgo(0)} value={birthdate} onChange={(e) => setBirthdate(e.target.value)} />
          <small className="muted">Solo mostramos tu edad.</small>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn btn--primary" disabled={!birthdate || busy}>{busy ? "Guardando…" : "Guardar la fecha"}</button>
      </form>
    </section>
  );
}
