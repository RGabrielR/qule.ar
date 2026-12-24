import { useEffect } from "react";
import { Link } from "react-router";
import { VERIFY_BANNER_DISMISSED } from "./verifyBanner";

/**
 * Aviso al volver de Google sin poder entrar.
 * account_not_linked: ya hay una cuenta con ese mail, creada con contraseña y sin confirmar. Better Auth no la une a
 * Google hasta que se confirme el mail (accountLinking.requireLocalEmailVerified), para que nadie se quede con la
 * cuenta de otra persona registrando antes su mail. Una vez confirmado, entrar con Google une las dos.
 */
export function GoogleSignInError({ code, canReset }: { code: string; canReset: boolean }) {
  // Si antes tocó "Ahora no" en el aviso de Yo, vuelve a aparecer: ahora lo necesita para poder confirmar el mail
  useEffect(() => {
    if (code === "account_not_linked") localStorage.removeItem(VERIFY_BANNER_DISMISSED);
  }, [code]);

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
      <span>Entrá con tu contraseña y confirmá el mail: si no te lo pedimos al entrar, tocá Yo. Después vas a poder entrar con Google.</span>
      {canReset && <Link to="/recuperar" className="linkbtn small">No me acuerdo la contraseña</Link>}
    </div>
  );
}
