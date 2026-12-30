import { useState } from "react";
import { Link, useParams } from "react-router";
import { api } from "../api";
import { DevPage } from "../features/suggestions/DevPage";
import { accessCode, accessUntil } from "../features/suggestions/devSuggestions";

/** A donde lleva el link de `npm run sugerencias entrar`: la persona compara el código y autoriza a su agente por un día. */
export function DevAuthorize() {
  const { hash = "" } = useParams();
  const [expiresAt, setExpiresAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function authorize() {
    setBusy(true);
    setError("");
    try {
      setExpiresAt((await api<{ expiresAt: string }>("/devs/key", { method: "POST", json: { hash: hash.toLowerCase() } })).expiresAt);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <DevPage title="Autorizar a tu agente" parent="/devs">
      {expiresAt ? (
        <div className="empty" role="status">
          <p className="empty__title">Listo</p>
          <p className="muted">Tu agente tiene acceso hasta el {accessUntil(expiresAt)}. Ya podés volver a la terminal.</p>
          <Link to="/devs" replace className="btn btn--small">Ver las sugerencias</Link>
        </div>
      ) : (
        <div className="section form">
          <p>¿Es el mismo código que ves en tu terminal?</p>
          <p className="suggestion__code">{accessCode(hash)}</p>
          <p className="muted small">Va a poder ver las sugerencias para devs y tomarlas a tu nombre durante un día. Si ya habías autorizado otro acceso, se corta.</p>
          <p className="muted small">Si no lo pediste vos recién, o el código no coincide, no lo autorices.</p>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="button" className="btn btn--primary" disabled={busy} onClick={authorize}>{busy ? "Autorizando…" : "Autorizar por un día"}</button>
          <Link to="/devs" replace className="btn">No autorizar</Link>
        </div>
      )}
    </DevPage>
  );
}
