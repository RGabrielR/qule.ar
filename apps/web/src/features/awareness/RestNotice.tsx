import { useEffect, useState } from "react";

/** Cuánto antes de vaciarse lo avisa el chat. */
const NOTICE_MS = 2 * 3_600_000;
const MAX_WAIT_MS = 2 ** 31 - 1;
const ZONE = { timeZone: "America/Argentina/Buenos_Aires" } as const;

type Closing = { at: string; back: string | null };

const hourInArgentina = (date: Date) => Number(date.toLocaleString("en-US", { hour: "numeric", hourCycle: "h23", ...ZONE }));

/** "31 de diciembre a las 12", en hora de Argentina. */
export function festiveTime(iso: string) {
  const date = new Date(iso);
  const day = date.toLocaleDateString("es-AR", { day: "numeric", month: "long", ...ZONE });
  const hour = hourInArgentina(date);
  return hour ? `${day} a las ${hour}` : day;
}

/** El cierre, si faltan dos horas o menos. Aparece solo aunque el chat ya estuviera abierto. */
export function useRestNotice(closing: Closing | null | undefined): Closing | null {
  const at = closing ? Date.parse(closing.at) : null;
  const [, update] = useState(0);
  useEffect(() => {
    const wait = at === null ? 0 : at - NOTICE_MS - Date.now();
    if (wait <= 0) return;
    const timer = setTimeout(() => update((n) => n + 1), Math.min(wait, MAX_WAIT_MS));
    return () => clearTimeout(timer);
  }, [at]);
  return closing && at !== null && at - Date.now() <= NOTICE_MS ? closing : null;
}

/**
 * Fijo arriba del chat de "Nadie brinda solo" las dos horas antes de que se vacíe (ver nochebuenaRest.ts en el API). No
 * se puede cerrar: se borran los mensajes de todo el grupo y conviene que nadie se entere después.
 */
export function RestNotice({ closing }: { closing: Closing }) {
  const hour = hourInArgentina(new Date(closing.at));
  return (
    <section className="notice night-prompt" aria-labelledby="rest-notice-title">
      <div className="night-prompt__text">
        <p id="rest-notice-title" className="night-prompt__question">A las {hour} se vacía el grupo</p>
        <p className="muted small">
          ¡Gracias por estas noches! Se borran los mensajes{closing.back
            ? ` y vuelve el ${festiveTime(closing.back)}. Ya sos parte: no hace falta que vuelvas a entrar.`
            : ". Nos vemos en las próximas fiestas."}
        </p>
        <p className="muted small">Si pegaste onda con alguien, escribile por privado antes.</p>
      </div>
    </section>
  );
}
