import { useState } from "react";

/**
 * Cuidados para la noche de Año Nuevo, arriba de Gente: de las 22 del 31 a las 8 del 1, en hora de Argentina.
 * Aparece y desaparece solo. Cerrado ocupa un renglón, porque esa noche también está el aviso del grupo. No guarda ni manda nada: lo único que queda es, en este dispositivo, que ya lo cerraste.
 *
 * Lo de la PEP (gratis, cuanto antes y hasta 72 horas después) sale de la página oficial del enlace. Que se pide en la
 * guardia lo dice el Ministerio de Salud de la provincia de Buenos Aires. Antes de cambiarlo, confirmalo en una fuente
 * oficial.
 */
const FROM = Date.parse("2026-12-31T22:00:00-03:00");
const TO = Date.parse("2027-01-01T08:00:00-03:00");
const KEY = "qule:aviso-cuidados-anio-nuevo-2027";
const INFO_URL = "https://www.argentina.gob.ar/salud/vih-sida/mas-opciones-para-prevenir-el-vih";

function wasClosed() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function NightCareNotice() {
  const [closed, setClosed] = useState(wasClosed);
  const now = Date.now();

  if (closed || now < FROM || now >= TO) return null;

  function close() {
    setClosed(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* sin storage: se oculta solo por ahora */
    }
  }

  return (
    <section className="notice hiv-day" aria-label="Si salís esta noche">
      <details className="night-care">
        <summary>Si salís esta noche, cuidate</summary>
        <div className="hiv-day__text">
          <ul className="hiv-day__list muted small">
            <li>Contale a alguien de confianza <b>dónde vas a estar</b>.</li>
            <li>Si tomaste, <b>no manejes</b>: volvé con alguien que no haya tomado.</li>
            <li>Llevá forros. Si no usaste o se rompió, existe la <b>PEP</b>: es gratis y se pide en la guardia de un hospital público, cuanto antes y hasta 72 horas después.</li>
          </ul>
          <div className="hiv-day__actions">
            <a className="btn btn--small btn--primary" href={INFO_URL} target="_blank" rel="noopener noreferrer">
              Más información
            </a>
            <button className="linkbtn small muted" onClick={close}>Cerrar</button>
          </div>
        </div>
      </details>
    </section>
  );
}
