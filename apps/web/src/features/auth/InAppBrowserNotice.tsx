import { isInAppBrowser } from "../../inAppBrowser";

/** En el navegador interno de Instagram, Facebook y otras apps, Google suele rechazar el ingreso. */
export function InAppBrowserNotice() {
  if (!isInAppBrowser()) return null;
  return (
    <div className="notice notice--info auth__notice" role="note">
      <b>Estás en el navegador de otra app</b>
      <span>Puede que Google no te deje entrar desde acá. Tocá el menú y elegí abrir en Chrome o Safari.</span>
    </div>
  );
}
