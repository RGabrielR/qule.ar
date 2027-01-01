import { useState } from "react";
import { ShareIcon } from "../../components/Icons";
import { shareLink } from "./shareLink";
import { profilePath } from "./sharedDestination";

/** El link a mi perfil. Solo está en Yo: el perfil de otra persona no se comparte desde la app. */
export function ShareProfile({ userId }: { userId: string }) {
  const [notice, setNotice] = useState("");

  async function share() {
    setNotice("");
    const result = await shareLink("Mi perfil en qule.ar", profilePath(userId));
    if (result === "copied") setNotice("Enlace copiado.");
    if (result === "failed") setNotice("No se pudo compartir tu perfil. Probá de nuevo.");
  }

  return (
    <div className="share-profile">
      <button type="button" className="btn" onClick={() => void share()}><ShareIcon /> Compartir mi perfil</button>
      <p className="muted small" role="status">{notice || "Para verlo hay que tener cuenta en qule.ar."}</p>
    </div>
  );
}
