import { useState } from "react";

/**
 * Aviso del Día Mundial de la respuesta al VIH (1 de diciembre).
 * Se muestra solo ese día en hora de Argentina y desaparece solo al día siguiente, sin otro deploy.
 * No guarda ni manda nada: lo único que queda es, en este dispositivo, que ya lo cerraste.
 */
const DAY = "2026-12-01";
const KEY = "qule:aviso-dia-vih-2026";
const INFO_URL = "https://www.argentina.gob.ar/salud/vih-sida";

function todayInArgentina() {
  // en-CA da la fecha como AAAA-MM-DD
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());
}

function wasClosed() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function HivDayNotice() {
  const [closed, setClosed] = useState(wasClosed);

  if (closed || todayInArgentina() !== DAY) return null;

  function close() {
    setClosed(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* sin storage: se oculta solo por ahora */
    }
  }

  return (
    <section className="notice hiv-day" aria-labelledby="hiv-day-title">
      <div className="hiv-day__text">
        <p id="hiv-day-title"><b>Hoy es el Día Mundial del VIH</b></p>
        <ul className="hiv-day__list muted small">
          <li><b>I = I:</b> una persona con VIH en tratamiento y con carga viral indetectable no lo transmite por vía sexual.</li>
          <li>Si cogés sin forro, existe la <b>PrEP</b>: es gratis en el sistema público de salud.</li>
          <li>El <b>test</b> es gratis y confidencial en hospitales y centros de salud públicos.</li>
          <li>El forro te sigue cuidando también de otras ITS.</li>
        </ul>
        <div className="hiv-day__actions">
          <a className="btn btn--small btn--primary" href={INFO_URL} target="_blank" rel="noopener noreferrer">
            Más información
          </a>
          <button className="linkbtn small muted" onClick={close}>Cerrar</button>
        </div>
      </div>
    </section>
  );
}
