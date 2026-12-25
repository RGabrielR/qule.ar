import { useEffect, useState } from "react";

/** Las 12 del 31, en hora de Argentina, estés donde estés: todo el grupo brinda a la vez. */
export const MIDNIGHT = Date.parse("2027-01-01T00:00:00-03:00");
/** Cuánto antes arranca la cuenta regresiva. */
export const COUNTDOWN_MS = 10 * 60_000;
/** Cuánto dura el "¡Feliz 2027!": quien vuelve a la app un ratito después de las 12 también lo ve. */
const PARTY_MS = 60_000;
const MAX_WAIT_MS = 2 ** 31 - 1;

/** Los segundos que faltan para las 12 en los últimos 10 minutos, 0 durante el primer minuto del año, o null. */
export function secondsToMidnight(now: number): number | null {
  const left = MIDNIGHT - now;
  if (left > COUNTDOWN_MS || left <= -PARTY_MS) return null;
  return Math.max(0, Math.ceil(left / 1000));
}

/** Cambia sola segundo a segundo, y se pone al día al volver a la app. Antes de los últimos 10 minutos no hace nada. */
export function useSecondsToMidnight(): number | null {
  const [seconds, setSeconds] = useState(() => secondsToMidnight(Date.now()));

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function update() {
      clearTimeout(timer);
      const left = MIDNIGHT - Date.now();
      setSeconds(secondsToMidnight(Date.now()));
      if (left <= -PARTY_MS) return;
      // Hasta que empiece la cuenta, hasta el próximo segundo justo, o hasta que termine el festejo
      const wait = left > COUNTDOWN_MS ? left - COUNTDOWN_MS : left > 0 ? left % 1000 || 1000 : left + PARTY_MS;
      timer = setTimeout(update, Math.min(wait, MAX_WAIT_MS));
    }
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return seconds;
}
