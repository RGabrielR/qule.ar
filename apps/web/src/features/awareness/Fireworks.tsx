/**
 * Los fuegos artificiales de las 12, detrás del "¡Feliz 2027!" (MidnightMoment): cada uno sube, se abre en chispas y se
 * apaga. Salen de a uno y los tres últimos casi juntos, sin destellos de pantalla completa. Es solo adorno: no suena, los lectores de pantalla no lo
 * leen, y con movimiento reducido no sale. Dónde se abre cada uno y su color están en styles.css.
 */
const BURSTS = Array.from({ length: 9 }, (_, i) => i);
const SPARKS = Array.from({ length: 16 }, (_, i) => i);

export function Fireworks() {
  return (
    <div className="fireworks" aria-hidden="true">
      {BURSTS.map((b) => <span key={b}>{SPARKS.map((s) => <i key={s} />)}</span>)}
    </div>
  );
}
