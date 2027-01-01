import type { Share } from "@mortero/shared/metrics";

export const percent = (share: NonNullable<Share>) => Math.round((share.n / share.of) * 100);
export const number = (n: number) => n.toLocaleString("es-AR");

/** Una barra con su porcentaje escrito y cuántas personas son. */
export function ShareBar({ label, share, muted, empty = "Muy pocas personas para mostrarlo", note }: {
  label: string; share: Share; muted?: boolean; empty?: string; note?: string;
}) {
  return (
    <li className="metric">
      <span className="metric__label">{label}</span>
      {share ? (
        <>
          <b className="metric__value">{percent(share)}%</b>
          <span className="metric__track" aria-hidden="true">
            <span className={`metric__fill${muted ? " metric__fill--muted" : ""}`} style={{ width: `${percent(share)}%` }} />
          </span>
          <span className="muted small metric__count">{number(share.n)} de {number(share.of)}{note && ` · ${note}`}</span>
        </>
      ) : <span className="muted small metric__count">{empty}</span>}
    </li>
  );
}
