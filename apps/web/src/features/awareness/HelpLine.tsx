/**
 * Una línea de ayuda en "Nadie brinda solo": las fiestas pueden ser difíciles y ahí no siempre hay alguien del equipo.
 * Cerrada ocupa un renglón y no se puede descartar, para que esté cuando haga falta. No guarda ni avisa nada: ni que la
 * abriste ni que llamaste.
 *
 * El número es el de la línea nacional de salud mental: gratis, las 24 horas y en todo el país
 * (https://www.argentina.gob.ar/dispositivo-0800). No va el 135: es para Capital y Gran Buenos Aires, y no
 * pudimos confirmar que atienda de madrugada. Antes de cambiarlo, confirmalo en una fuente oficial.
 */
export function HelpLine() {
  return (
    <details className="help-line small">
      <summary>¿Se te hace difícil? Hablá con alguien</summary>
      <div className="help-line__body">
        <p>La línea nacional de salud mental te escucha gratis, las 24 horas y en todo el país.</p>
        <a className="btn btn--small btn--primary" href="tel:08009990091">Llamar al 0800-999-0091</a>
        <p className="muted">Si hay peligro ahora, llamá al 911.</p>
      </div>
    </details>
  );
}
