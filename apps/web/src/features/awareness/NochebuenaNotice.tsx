import { useState } from "react";
import { Link } from "react-router";
import { ChristmasLights } from "./ChristmasLights";
import { isNochebuena, useNochebuenaGroup } from "./christmas";

/**
 * Aviso de Nochebuena compartida: el grupo "Nadie brinda solo", para pasar las fiestas charlando a la distancia.
 * Sale el 24 y el 25 de diciembre en hora de Argentina, solo si el servidor tiene el grupo (NOCHEBUENA_GROUP_ID), y
 * desaparece solo, sin otro deploy. No guarda ni manda nada: lo único que queda es, en este dispositivo, que ya lo
 * cerraste.
 */
const KEY = "qule:aviso-nochebuena-2026";

function wasClosed() {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
}

export function NochebuenaNotice() {
  const [closed, setClosed] = useState(wasClosed);
  const group = useNochebuenaGroup();

  if (closed || !group || !isNochebuena()) return null;

  function close() {
    setClosed(true);
    try {
      localStorage.setItem(KEY, "1");
    } catch {
      /* sin storage: se oculta solo por ahora */
    }
  }

  return (
    <section className="notice hiv-day navidad nochebuena" aria-labelledby="nochebuena-title">
      <ChristmasLights />
      <div className="hiv-day__text">
        <p id="nochebuena-title"><b>Nadie brinda solo</b> <span aria-hidden="true">🎅</span></p>
        <p className="muted small">
          En Nochebuena y Navidad hay un grupo abierto para pasar las fiestas charlando, estés donde estés. Si las pasás sin
          compañía, o con gente con la que no podés ser quien sos, vení.
        </p>
        <div className="hiv-day__actions">
          <Link className="btn btn--small btn--primary" to={`/grupos/${group}`}>Entrar al grupo</Link>
          <button className="btn btn--small btn--ghost" onClick={close}>Cerrar</button>
        </div>
      </div>
    </section>
  );
}
