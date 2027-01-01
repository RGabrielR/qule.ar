import { Link } from "react-router";

/**
 * Aviso al volver de Google sin poder entrar.
 * account_not_linked: ya hay una cuenta con ese mail y Google no confirmó que el mail sea de esa persona (es raro: una
 * cuenta de Google con un mail de otro servicio, sin confirmar). Si Google sí lo confirmó, entra directo y las dos se
 * unen, aunque en qule.ar falte confirmarlo (ver googleLink.ts en el API).
 */
export function GoogleSignInError({ code, canReset }: { code: string; canReset: boolean }) {
  // Si canceló en Google no hace falta decir nada
  if (code === "access_denied") return null;
  if (code === "DISPOSABLE_EMAIL") {
    return <p className="notice notice--error auth__notice" role="alert">Ese correo es temporal. Usá tu correo habitual.</p>;
  }
  // Después de una suspensión grave (ver apps/api/src/signupBlock.ts). Mismo texto que al registrarse con mail.
  if (code === "SIGNUP_BLOCKED") {
    return <p className="notice notice--error auth__notice" role="alert">No pudimos crear la cuenta. Si creés que es un error, escribinos a privacidad@qule.ar.</p>;
  }
  // La cookie no llegó, o el intento ya se usó o venció
  if (code === "state_mismatch") {
    return (
      <div className="notice notice--error auth__notice" role="alert">
        <b>No se pudo entrar con Google</b>
        <span>El intento se cortó. Probá de nuevo y terminá en este mismo navegador.</span>
      </div>
    );
  }
  if (code !== "account_not_linked") {
    return <p className="notice notice--error auth__notice" role="alert">No se pudo entrar con Google. Probá de nuevo.</p>;
  }
  return (
    <div className="notice notice--info auth__notice" role="alert">
      <b>Ya tenés una cuenta con ese mail</b>
      <span>Google todavía no confirmó que ese mail sea tuyo. Entrá con tu contraseña.</span>
      {canReset && <Link to="/recuperar" className="linkbtn small">No me acuerdo la contraseña</Link>}
    </div>
  );
}
