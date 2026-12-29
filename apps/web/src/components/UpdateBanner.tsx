import { useEffect, useRef, useState } from "react";
import { latestVersion, postpone, shouldOffer, THIS_VERSION, updateTo } from "../appVersion";

/** Cada cuánto se fija, mientras la app está a la vista. */
const CHECK_EVERY_MS = 15 * 60_000;
/** Si la app estuvo en segundo plano más que esto, al volver se actualiza sola, sin preguntar. */
const AUTO_RELOAD_AFTER_MS = 30 * 60_000;

/**
 * La app agregada a la pantalla de inicio no se recarga nunca: el celu la deja suspendida y al volver sigue
 * la versión vieja (y en iPhone no hay botón de recargar). Esto se fija si hay una versión nueva:
 * - al volver a la app y cada 15 minutos;
 * - si volvés después de un buen rato, se actualiza sola, porque no estabas haciendo nada;
 * - si no, aparece un aviso para actualizar cuando quieras, así no se pierde lo que estás escribiendo.
 * Al abrir la app se ve la que quedó guardada en el dispositivo (ver public/sw.js): si ya hay otra y todavía no tocaste
 * nada, también se actualiza sola.
 * Con la misma versión se insiste una vez por día como mucho (ver appVersion.ts).
 */
export function UpdateBanner() {
  const [available, setAvailable] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const hiddenSince = useRef<number | null>(null);

  useEffect(() => {
    let stopped = false;
    let touched = false;
    const onTouch = () => { touched = true; };
    window.addEventListener("pointerdown", onTouch, { once: true, capture: true });
    window.addEventListener("keydown", onTouch, { once: true, capture: true });

    async function check(autoReload = false, opening = false) {
      const v = await latestVersion();
      if (stopped || !v || v === THIS_VERSION) return;
      if ((autoReload || (opening && !touched)) && await updateTo(v)) return;
      if (stopped || !shouldOffer(v)) return;
      setAvailable(v);
      // Que el service worker también se renueve
      navigator.serviceWorker?.getRegistration().then((r) => r?.update()).catch(() => {});
    }

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenSince.current = Date.now();
        return;
      }
      const away = hiddenSince.current ? Date.now() - hiddenSince.current : 0;
      hiddenSince.current = null;
      check(away > AUTO_RELOAD_AFTER_MS);
    };

    const onOnline = () => check();
    check(false, Boolean(navigator.serviceWorker?.controller));
    const timer = setInterval(() => document.visibilityState === "visible" && check(), CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", onOnline);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pointerdown", onTouch, { capture: true });
      window.removeEventListener("keydown", onTouch, { capture: true });
    };
  }, []);

  if (!available) return null;

  const later = () => { postpone(available); setAvailable(null); };
  const update = async () => {
    setUpdating(true);
    if (await updateTo(available)) return;
    setUpdating(false);
    setAvailable(null);
  };

  return (
    <div className="update-banner" role="status">
      <b className="update-banner__text">Hay una versión nueva</b>
      <div className="row">
        <button className="linkbtn small" disabled={updating} onClick={later}>Después</button>
        <button className="btn btn--small btn--primary" disabled={updating} onClick={update}>Actualizar</button>
      </div>
    </div>
  );
}
