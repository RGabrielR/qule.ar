import { useEffect, useState } from "react";
import { api } from "../../api";
import { accessUntil } from "./devSuggestions";

/** El acceso del agente de IA de esta persona: hasta cuándo dura y cómo cortarlo. Se autoriza en DevAuthorize. */
export function DevAccess() {
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ expiresAt: string | null }>("/devs/key").then((r) => setExpiresAt(r.expiresAt)).catch((e) => setError((e as Error).message));
  }, []);

  async function remove() {
    setBusy(true);
    setError("");
    try {
      await api("/devs/key", { method: "DELETE" });
      setExpiresAt(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="section form" aria-labelledby="dev-access">
      <h2 id="dev-access" className="section__title section__title--tight">Tu agente de IA</h2>
      <p className="muted small">Puede ver estas sugerencias y tomarlas a tu nombre, nada más de tu cuenta. Lo autorizás vos y dura un día.</p>
      {expiresAt ? (
        <>
          <p>Tiene acceso hasta el {accessUntil(expiresAt)}.</p>
          <button type="button" className="btn" disabled={busy} onClick={remove}>Cortar el acceso</button>
        </>
      ) : (
        <p className="muted small">Ahora no tiene acceso. Para dárselo, corré <code>npm run sugerencias entrar</code> en la carpeta del proyecto y abrí el link que aparece.</p>
      )}
      {error && <p className="error small" role="alert">{error}</p>}
    </section>
  );
}
