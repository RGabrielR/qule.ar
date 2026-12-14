import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api } from "../../api";
import { APP_NAME } from "../../brand";
import { linkHints } from "./linkHints";

type Check = "checking" | "ok" | "dangerous";

/** Si el servidor no contesta en este tiempo, se deja abrir igual: las listas no son una garantía. */
const CHECK_TIMEOUT_MS = 4_000;

export function ExternalLinkDialog({ destination, onClose }: { destination: URL; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const [check, setCheck] = useState<Check>("checking");
  const hints = linkHints(destination);

  useLayoutEffect(() => {
    const dialog = dialogRef.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  // Se pregunta al servidor de qule.ar, que compara contra listas de phishing que ya tiene bajadas (el link no sale de ahí)
  useEffect(() => {
    let done = false;
    const timer = window.setTimeout(() => { done = true; setCheck("ok"); }, CHECK_TIMEOUT_MS);
    api<{ dangerous: boolean }>("/links/check", { method: "POST", json: { url: destination.href } })
      .then((r) => { if (!done) setCheck(r.dangerous ? "dangerous" : "ok"); })
      .catch(() => { if (!done) setCheck("ok"); })
      .finally(() => { done = true; window.clearTimeout(timer); });
    return () => { done = true; window.clearTimeout(timer); };
  }, [destination.href]);

  const dangerous = check === "dangerous";

  return createPortal(
    <dialog
      ref={dialogRef}
      className="external-link-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id={titleId}>Abrir enlace externo</h2>
      <p id={descriptionId}>
        Vas a salir de {APP_NAME} a <strong><bdi dir="ltr">{destination.host}</bdi></strong>.
      </p>
      <div aria-live="polite">
        {dangerous ? (
          <p className="external-link-dialog__danger" role="alert">
            Este enlace figura en listas de sitios de estafas o robo de cuentas. Para cuidarte, no lo abrimos.
            {" "}<a href="mailto:privacidad@qule.ar?subject=Enlace%20bloqueado%20por%20error">¿Es un error? Avisanos</a>.
          </p>
        ) : hints.length > 0 && (
          <ul className="external-link-dialog__hints">
            {hints.map((hint) => <li key={hint}>{hint}</li>)}
          </ul>
        )}
        {check === "checking" && <p className="muted small">Revisando el enlace…</p>}
      </div>
      <div className="row">
        <button className="btn" type="button" onClick={onClose}>{dangerous ? "Volver" : "Cancelar"}</button>
        {!dangerous && (
          <button
            className="btn btn--primary"
            type="button"
            disabled={check === "checking"}
            onClick={() => {
              window.open(destination.href, "_blank", "noopener,noreferrer");
              onClose();
            }}
          >
            Continuar
          </button>
        )}
      </div>
    </dialog>,
    document.body,
  );
}
