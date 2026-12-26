import { useState } from "react";
import { festiveThanksDay, useNochebuenaGroup } from "./christmas";

/**
 * El día después de cada noche de "Nadie brinda solo" (ver festiveThanksDay): gracias a quienes participaron, y que el
 * grupo se vació. Sale solo si el servidor tiene el grupo y se va solo. Lo único que guarda es, en este dispositivo,
 * que ya lo cerraste.
 */
const keyFor = (back: string | null) => `qule:gracias-nadie-brinda-solo-${back ? "navidad" : "anio-nuevo"}`;

function wasClosed(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function FestiveThanksNotice() {
  const day = festiveThanksDay();
  const key = keyFor(day?.back ?? null);
  const [closed, setClosed] = useState(() => wasClosed(key));
  const group = useNochebuenaGroup();

  if (!day || closed || !group) return null;

  function close() {
    setClosed(true);
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* sin storage: se oculta solo por ahora */
    }
  }

  return (
    <section className="notice hiv-day navidad" aria-labelledby="festive-thanks-title">
      <div className="hiv-day__text">
        <p id="festive-thanks-title"><b>Gracias por no dejar a nadie brindando solo</b></p>
        <p className="muted small">
          {day.back
            ? `Gracias a quienes pasaron Nochebuena y Navidad en el grupo. Se borraron los mensajes para arrancar de cero: vuelve ${day.back} para despedir el año.`
            : "Gracias a quienes despidieron el año en el grupo. Se borraron los mensajes y el grupo descansa hasta las próximas fiestas."}
        </p>
        <div className="hiv-day__actions">
          <button className="btn btn--small btn--ghost" onClick={close}>Cerrar</button>
        </div>
      </div>
    </section>
  );
}
