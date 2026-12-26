import { useState } from "react";
import { chromeIntentUrl } from "@mortero/shared/inAppBrowser";
import { isAndroid } from "../../inAppBrowser";

/**
 * En el navegador interno de Instagram, Facebook y otras apps, Google no deja entrar: la persona queda trabada en una
 * página de Google. En lugar de "Seguir con Google" se ofrece abrir qule.ar en Chrome (Android) o copiar el link
 * (iPhone), y entrar con el email sigue a mano. En iPhone queda "Probar igual", porque algunas apps sí lo permiten; en
 * Android casi nunca anda (1 de 114 intentos en diciembre de 2026).
 */
export function InAppBrowserNotice({ onTryGoogle, busy }: { onTryGoogle: () => void; busy: boolean }) {
  const [copied, setCopied] = useState(false);
  const android = isAndroid();

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <>
      <div className="notice notice--info auth__notice" role="note">
        <b>Estás en el navegador de otra app</b>
        <span>
          {android
            ? "Google no deja entrar desde acá. Abrí qule.ar en Chrome para seguir con Google, o entrá con tu email."
            : "Google no deja entrar desde acá. Tocá el menú de la app y elegí abrir en Safari, o entrá con tu email."}
        </span>
        {!android && (
          <button type="button" className="linkbtn small" disabled={busy} onClick={onTryGoogle}>
            {busy ? "Abriendo Google…" : "Probar igual con Google"}
          </button>
        )}
      </div>
      {android ? (
        <a className="btn btn--google" href={chromeIntentUrl(window.location.href)}>Abrir en Chrome</a>
      ) : (
        <button type="button" className="btn btn--google" onClick={() => void copyLink()}>
          {copied ? "Link copiado: pegalo en Safari" : "Copiar el link"}
        </button>
      )}
    </>
  );
}
