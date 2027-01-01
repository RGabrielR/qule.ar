import { Fragment, useEffect, useState } from "react";
import { APP_NAME } from "../brand";
import { isInAppBrowser } from "../inAppBrowser";
import { installSteps, isIOS, isStandalone } from "../iosInstall";
import { useNoticeTurn } from "../features/navigation/noticeTurn";

// Chrome/Android avisa que la app se puede instalar con este evento. Lo guardamos apenas carga la página,
// porque puede llegar antes de que se monte el componente.
type InstallEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
let deferred: InstallEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

const KEY = "mortero:instalar-oculto";
/** En iPhone y iPad es la única forma de tener avisos, así que se vuelve a ofrecer un mes después de "Ahora no". */
const IOS_HIDE_MS = 30 * 86_400_000;

function wasHidden() {
  try {
    const hidden = Number(localStorage.getItem(KEY) || 0);
    return isIOS() ? Date.now() - hidden < IOS_HIDE_MS : hidden > 0;
  } catch {
    return false;
  }
}

/** Invita a instalar qule.ar como app. En iPhone explica los pasos, porque ahí no hay un botón que lo haga. */
export function InstallBanner() {
  const [, force] = useState(0);
  const [hidden, setHidden] = useState(wasHidden);

  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);

  const ios = isIOS();
  // En el navegador de Instagram y otros no se puede instalar: ahí NotifyBanner explica cómo salir
  const myTurn = useNoticeTurn("install", !hidden && !isStandalone() && (Boolean(deferred) || (ios && !isInAppBrowser())));
  if (!myTurn) return null;
  const steps = ios ? installSteps() : [];

  function hide() {
    setHidden(true);
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {
      /* sin storage: se oculta solo por ahora */
    }
  }

  async function install() {
    if (!deferred) return;
    await deferred.prompt();
    await deferred.userChoice.catch(() => null);
    deferred = null;
    force((n) => n + 1);
  }

  return (
    <div className="notice install">
      <img src="/icon-192.png" alt="" className="install__icon" />
      <div className="install__text">
        <p><b>Instalá {APP_NAME}</b></p>
        {ios ? (
          <>
            <p className="small">
              Tocá {steps.map((step, i) => (
                <Fragment key={step}>{i > 0 && (i === steps.length - 1 ? " y " : ", ")}<b>{step}</b></Fragment>
              ))}.
            </p>
            <p className="muted small">Así te llegan los avisos. La primera vez te va a pedir que entres de nuevo.</p>
          </>
        ) : (
          <p className="muted small">Se abre como una app, sin tienda y sin ocupar casi nada.</p>
        )}
      </div>
      <div className="install__actions">
        {!ios && <button className="btn btn--small btn--primary" onClick={install}>Instalar</button>}
        <button className="linkbtn small muted" onClick={hide}>Ahora no</button>
      </div>
    </div>
  );
}
