import { Fireworks } from "./Fireworks";
import { MIDNIGHT, useSecondsToMidnight } from "./midnight";
import { StarShower } from "./StarShower";

/**
 * Las 12 en "Nadie brinda solo": una cuenta regresiva en un renglón los últimos 10 minutos, que se sigue viendo
 * mientras se escribe, y a las 12 un "¡Feliz 2027!" con fuegos artificiales y una lluvia de estrellas. No tapa los toques: se puede seguir
 * escribiendo. No guarda ni manda nada.
 */
export function MidnightMoment() {
  const seconds = useSecondsToMidnight();
  if (seconds === null) return null;
  if (seconds > 0) {
    const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
    // Quien está en otro huso ve que la cuenta es la de Argentina
    const elsewhere = new Date(MIDNIGHT).getHours() !== 0;
    return (
      <p className="midnight-count" role="timer">
        Faltan <b>{clock}</b> para las 12{elsewhere ? " en Argentina" : ""}
      </p>
    );
  }
  return (
    <>
      <StarShower />
      <div className="midnight-party">
        <Fireworks />
        <p role="status">¡Feliz 2027!</p>
      </div>
    </>
  );
}
