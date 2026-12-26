import { Fireworks } from "./Fireworks";
import { MatesToast } from "./MatesToast";
import { MIDNIGHT, useSecondsToMidnight } from "./midnight";
import { StarShower } from "./StarShower";

/** Desde cuándo la cuenta va en grande, en el medio del chat. */
const LAST_SECONDS = 10;

/**
 * Las 12 en "Nadie brinda solo": una cuenta regresiva en un renglón los últimos 10 minutos, que se sigue viendo
 * mientras se escribe; los últimos 10 segundos, en grande; y a las 12 un "¡Feliz 2027!" con dos mates que brindan,
 * fuegos artificiales y una lluvia de estrellas. No tapa los toques: se puede seguir escribiendo. No guarda ni manda nada.
 */
export function MidnightMoment() {
  const seconds = useSecondsToMidnight();
  if (seconds === null) return null;
  if (seconds > 0) {
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    // Quien está en otro huso ve que la cuenta es la de Argentina
    const elsewhere = new Date(MIDNIGHT).getHours() !== 0;
    return (
      <>
        <p className="midnight-count" role="timer">
          Faltan <b>{clock}</b> para las 12{elsewhere ? " en Argentina" : ""}
        </p>
        {seconds <= LAST_SECONDS && <div className="midnight-last" aria-hidden><b key={seconds}>{seconds}</b></div>}
      </>
    );
  }
  return (
    <>
      <StarShower />
      <div className="midnight-party">
        <Fireworks />
        <MatesToast />
        <p role="status">¡Feliz 2027!</p>
      </div>
    </>
  );
}
