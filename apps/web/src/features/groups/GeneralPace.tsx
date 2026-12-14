import { GENERAL_PACE_SECONDS, GENERAL_PACES } from "@mortero/shared/generalPace";
import { useState } from "react";
import { api, type SpamRules } from "../../api";

/** Cuántos mensajes por persona cada 2 minutos en el general. Solo la administración general. */
export function GeneralPace({ rules, onChange }: { rules: SpamRules; onChange: (rules: SpamRules) => void }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const inWindow = rules.burst * rules.intervalSeconds === GENERAL_PACE_SECONDS;

  async function choose(messages: number) {
    setSaving(true);
    setError("");
    try {
      const saved = await api<{ rules: SpamRules }>("/admin/general/pace", { method: "PUT", json: { messages } });
      onChange(saved.rules);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="section">
      <div className="stack">
      <h2 className="section__title" id="ritmo-general">Ritmo del general</h2>
      <p className="muted small">Mensajes por persona cada 2 minutos. El cambio vale para todo el mundo, en el momento.</p>
      <div className="chips" role="group" aria-labelledby="ritmo-general">
        {GENERAL_PACES.map((n) => {
          const on = inWindow && rules.burst === n;
          return (
            <button
              key={n} type="button" className={`chip ${on ? "chip--on" : ""}`} aria-pressed={on} disabled={saving}
              aria-label={`${n} ${n === 1 ? "mensaje" : "mensajes"} cada 2 minutos`} onClick={() => !on && void choose(n)}
            >
              {n}
            </button>
          );
        })}
      </div>
      {error && <p className="error small" role="alert">{error}</p>}
      </div>
    </section>
  );
}
