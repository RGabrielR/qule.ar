import { useState } from "react";
import { authClient } from "../../api";
import { useMe } from "../../App";

/** Queda guardado cuando alguien toca "Ahora no". */
const DISMISSED = "qule:aviso-confirmar-mail";

/** El aviso en Yo es para las cuentas anteriores al requisito de confirmación. */
export function VerifyEmailBanner() {
  const { me } = useMe();
  const [state, setState] = useState<"idle" | "busy" | "sent" | "error">("idle");
  const [dismissed, setDismissed] = useState(() => localStorage.getItem(DISMISSED) === "1");

  if (!me?.profile || !me.user.listed || me.user.emailVerified || dismissed) return null;

  async function resend() {
    setState("busy");
    const res = await authClient.sendVerificationEmail({ email: me!.user.email, callbackURL: "/" });
    setState(res.error ? "error" : "sent");
  }

  function dismiss() {
    localStorage.setItem(DISMISSED, "1");
    setDismissed(true);
  }

  return (
    <div className="notify-banner notify-banner--inline" role="region" aria-label="Confirmar mail">
      <div className="notify-banner__text">
        <b>Confirmá tu mail</b>
        <span className="muted small">
          {state === "sent"
            ? "Listo, te mandamos un link. Mirá también en spam."
            : "Así sabemos que es tuyo y podés recuperar la cuenta si te olvidás la contraseña."}
        </span>
        {/* En su propio renglón: un mail largo se cortaba por la mitad y apretaba los botones */}
        <span className="small verify-email__address" title={me.user.email}>{me.user.email}</span>
        {state === "error" && <span className="error small" role="alert">No se pudo mandar. Probá en un rato.</span>}
      </div>
      <div className="notify-banner__actions">
        {state !== "sent" && (
          <button className="btn btn--small btn--primary" disabled={state === "busy"} onClick={resend}>
            {state === "busy" ? "…" : "Mandame el link"}
          </button>
        )}
        <button className="btn btn--small btn--ghost" onClick={dismiss}>Ahora no</button>
      </div>
    </div>
  );
}
