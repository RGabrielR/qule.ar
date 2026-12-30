import { useState } from "react";
import { Link } from "react-router";
import { ChristmasLights } from "./ChristmasLights";
import { FallingStars } from "./FallingStars";
import { isNewYearNotice, isNochebuena, useNochebuenaGroup } from "./christmas";

/**
 * Aviso de Nochebuena compartida: el grupo "Nadie brinda solo", para pasar las fiestas charlando a la distancia.
 * Sale el 24 y el 25 de diciembre, y de nuevo el 31 desde las 12 y el 1 con los colores de Año Nuevo, en hora de Argentina. Solo si
 * el servidor tiene el grupo (NOCHEBUENA_GROUP_ID), y desaparece solo, sin otro deploy. No guarda ni manda nada: lo
 * único que queda es, en este dispositivo, que ya lo cerraste. Cerrar el de Navidad no cierra el de Año Nuevo.
 */
const NOCHEBUENA = {
  key: "qule:aviso-nochebuena-2026",
  skin: "navidad",
  text: "En Nochebuena y Navidad hay un grupo abierto para pasar las fiestas charlando, estés donde estés. Si las pasás sin compañía, o con gente con la que no podés ser quien sos, vení.",
};
const NEW_YEAR = {
  key: "qule:aviso-anio-nuevo-2027",
  skin: "anio-nuevo",
  text: "El 31 y el 1 hay un grupo abierto para despedir el año y brindar a las 12, estés donde estés. Si lo pasás sin compañía, o con gente con la que no podés ser quien sos, vení.",
};

function wasClosed(key: string) {
  try {
    return localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}

export function NochebuenaNotice() {
  const notice = isNochebuena() ? NOCHEBUENA : isNewYearNotice() ? NEW_YEAR : null;
  const [closed, setClosed] = useState<string | null>(null);
  const group = useNochebuenaGroup();

  if (!notice || !group || closed === notice.key || wasClosed(notice.key)) return null;

  function close(key: string) {
    setClosed(key);
    try {
      localStorage.setItem(key, "1");
    } catch {
      /* sin storage: se oculta solo por ahora */
    }
  }

  return (
    <section className={`notice hiv-day nochebuena ${notice.skin}`} aria-labelledby="nochebuena-title">
      {notice === NEW_YEAR ? <FallingStars /> : <ChristmasLights />}
      <div className="hiv-day__text">
        <p id="nochebuena-title"><b>Nadie brinda solo</b></p>
        <p className="muted small">{notice.text}</p>
        <div className="hiv-day__actions">
          <Link className="btn btn--small btn--primary" to={`/grupos/${group}`}>Entrar al grupo</Link>
          <button className="btn btn--small btn--ghost" onClick={() => close(notice.key)}>Cerrar</button>
        </div>
      </div>
    </section>
  );
}
