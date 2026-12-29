import type { TimedScreen, TimingSummary } from "@mortero/shared/timings";
import { useEffect, useState } from "react";
import { api } from "../../api";
import { ShareBar } from "./ShareBar";

const LABELS: Record<TimedScreen, string> = {
  "abrir-app": "Abrir la app instalada", "abrir-web": "Abrirla en el navegador",
  gente: "Gente", grupos: "Grupos", mensajes: "Mensajes", yo: "Yo", chat: "Un chat privado", "chat-grupo": "El chat de un grupo",
};
const seconds = (ms: number) => `${(ms / 1000).toLocaleString("es-AR")} s`;

/** Cuánto tarda en aparecer cada pantalla: cuenta veces, no personas. */
export function Timings() {
  const [timings, setTimings] = useState<TimingSummary[] | null>(null);
  const [error, setError] = useState(false);
  useEffect(() => {
    api<TimingSummary[]>("/metrics/timings").then(setTimings).catch(() => setError(true));
  }, []);

  return (
    <section className="rcard" aria-labelledby="metrics-timings">
      <h2 id="metrics-timings" className="metrics__title">Cuánto tarda en aparecer</h2>
      <p className="muted small">
        Últimos 7 días, en veces y no en personas. La meta es que 9 de cada 10 veces la app abra en menos de 1 segundo
        y las pantallas aparezcan en menos de 0,2.
      </p>
      {error ? <p className="notice notice--error" role="alert">No pudimos cargar esta parte.</p>
        : !timings ? <p className="muted small" role="status">Cargando…</p>
        : (
          <ul className="metrics__list">
            {timings.map(({ screen, goal, result }) => (
              <ShareBar key={screen} label={`${LABELS[screen]}, en menos de ${seconds(goal)}`} share={result} muted={!!result && result.n < result.of * 0.9}
                empty="Se midió muy pocas veces" note={result ? `9 de cada 10 veces: hasta ${seconds(result.most)}` : undefined} />
            ))}
          </ul>
        )}
    </section>
  );
}
