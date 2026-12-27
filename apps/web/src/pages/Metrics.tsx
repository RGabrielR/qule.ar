import type { FirstWeekStep, MetricsData, MetricsResponse, Share } from "@mortero/shared/metrics";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { BackIcon } from "../components/Icons";
import { number, percent, ShareBar } from "../features/metrics/ShareBar";
import { Timings } from "../features/metrics/Timings";
import { Trips } from "../features/metrics/Trips";
import { useSectionBack } from "../useSectionBack";

const FUNNEL_LABELS: Record<MetricsData["funnel"][number]["step"], string> = {
  confirmed: "Confirmó el mail",
  profile: "Completó el perfil",
  photo: "Subió una foto",
  toque: "Mandó un toque",
  group: "Entró a un grupo",
  wrote: "Escribió por privado",
  answered: "Tuvo una charla de ida y vuelta",
};
const DID_LABELS: Record<FirstWeekStep, string> = {
  photo: "Subir una foto", toque: "Mandar un toque", group: "Entrar a un grupo",
  wrote: "Escribir por privado", answered: "Tener una charla de ida y vuelta",
};

// La base guarda la fecha sola: a mediodía no cambia de día en ningún huso
const date = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("es-AR", { day: "numeric", month: "short" });
const cell = (share: Share) => (share ? `${percent(share)}%` : "–");

/** Números de la app: solo totales, para saber dónde se frena la gente. Ver docs/NUMEROS.md. */
export function Metrics() {
  const back = useSectionBack("/yo");
  const [result, setResult] = useState<MetricsResponse | null>(null);
  const [error, setError] = useState(false);
  const load = useCallback(() => {
    setError(false);
    api<MetricsResponse>("/metrics").then(setResult).catch(() => setError(true));
  }, []);
  useEffect(load, [load]);

  return (
    <div className="page">
      <header className="topbar topbar--thread">
        <button className="iconbtn" onClick={back} aria-label="Volver"><BackIcon /></button>
        <h1 className="topbar__title topbar__title--sm">Números de la app</h1>
      </header>
      <div className="page__body">
        {error ? (
          <div className="empty">
            <p className="notice notice--error" role="alert">No pudimos cargar los números.</p>
            <button type="button" className="btn" onClick={load}>Reintentar</button>
          </div>
        ) : !result ? (
          <div className="empty"><p className="muted" role="status">Cargando…</p></div>
        ) : result.day === null ? (
          <>
            <div className="empty"><p className="muted">Todavía no hay números. Se calculan una vez por día, a la madrugada.</p></div>
            <div className="metrics"><Trips /></div>
          </>
        ) : <Numbers {...result} />}
      </div>
    </div>
  );
}

function Numbers({ day, data, previous }: Extract<MetricsResponse, { day: string }>) {
  const { active, funnel, stays, left, weeks } = data;
  const kpis = [
    { label: "Entraron en 24 horas", key: "day" }, { label: "En 7 días", key: "week" },
    { label: "En 28 días", key: "month" }, { label: "Cuentas nuevas en 7 días", key: "signups" },
  ] as const;
  return (
    <>
      <p className="muted small page-note">Calculado el {date(day)}. Son totales de toda la app: nadie puede ver qué hizo una persona.</p>
      <dl className="kpis">
        {kpis.map(({ label, key }) => (
          <div key={key}>
            <dt>{label}</dt><dd>{number(active[key])}</dd>
            {previous && <dd className="metric__before">{number(previous.active[key])} el {date(previous.day)}</dd>}
          </div>
        ))}
      </dl>

      <div className="metrics">
        <section className="rcard" aria-labelledby="metrics-funnel">
          <h2 id="metrics-funnel" className="metrics__title">Dónde se frenan</h2>
          <p className="muted small">De quienes crearon la cuenta en las 4 semanas anteriores a la última, cuántas personas hicieron cada cosa en su primera semana.</p>
          <ul className="metrics__list">
            {funnel.map((f) => <ShareBar key={f.step} label={FUNNEL_LABELS[f.step]} share={f.share} />)}
          </ul>
        </section>

        <section className="rcard" aria-labelledby="metrics-stays">
          <h2 id="metrics-stays" className="metrics__title">Quiénes se quedan</h2>
          <p className="muted small">Cuántas personas siguieron entrando después de la primera semana, según lo que hicieron en ella. Que vayan juntas no prueba que una cosa cause la otra.</p>
          {stays.map((s) => (
            <div key={s.step} className="metrics__pair">
              <h3 className="small">{DID_LABELS[s.step]}</h3>
              <ul className="metrics__list">
                <ShareBar label="Lo hicieron" share={s.did} />
                <ShareBar label="No lo hicieron" share={s.didNot} muted />
              </ul>
            </div>
          ))}
        </section>

        <section className="rcard" aria-labelledby="metrics-left">
          <h2 id="metrics-left" className="metrics__title">Quiénes no volvieron</h2>
          <p className="muted small">
            {number(left.total)} personas de las últimas 12 semanas no entran hace más de 14 días. Así les fue con los mensajes en su primera semana.
          </p>
          <ul className="metrics__list">
            <ShareBar label="No escribieron ni les escribieron" share={left.silent} />
            <ShareBar label="Escribieron y nadie les contestó" share={left.unanswered} />
            <ShareBar label="Les escribieron y no contestaron" share={left.unreplied} />
            <ShareBar label="Tuvieron una charla de ida y vuelta" share={left.talked} />
          </ul>
        </section>

        <Timings />

        <Trips />

        <section className="rcard" aria-labelledby="metrics-weeks">
          <h2 id="metrics-weeks" className="metrics__title">Semana por semana</h2>
          <p className="muted small">Cuántas personas volvieron a entrar pasados 1, 7 y 30 días de crear la cuenta. El guion es que todavía no pasó el tiempo o que son muy pocas.</p>
          <table className="metrics__table">
            <thead><tr><th scope="col">Desde</th><th scope="col">Perfiles</th><th scope="col">1 día</th><th scope="col">7 días</th><th scope="col">30 días</th></tr></thead>
            <tbody>
              {weeks.map((w) => (
                <tr key={w.from}>
                  <th scope="row">{date(w.from)}</th><td>{number(w.profiles)}</td><td>{cell(w.d1)}</td><td>{cell(w.d7)}</td><td>{cell(w.d30)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <p className="muted small">Las cuentas borradas no entran en ningún número, porque de ellas no queda nada. Las suspendidas cuentan solo como altas.</p>
      </div>
    </>
  );
}
