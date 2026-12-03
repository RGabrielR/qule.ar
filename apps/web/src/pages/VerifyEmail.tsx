import { useEffect, useState } from "react";
import { authClient } from "../api";
import { Logo } from "../components/Logo";
import { Wordmark } from "../components/Wordmark";

export function VerifyEmail({ email, callbackURL, reload }: { email: string; callbackURL: string; reload: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    window.addEventListener("focus", reload);
    return () => window.removeEventListener("focus", reload);
  }, [reload]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setStatus("");
    setError("");
    try {
      await action();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="auth">
      <div className="auth__hero">
        <Logo className="auth__logo" />
        <Wordmark big />
      </div>
      <section className="auth__card auth__card--verify" aria-labelledby="verify-email-title">
        <h1 className="auth__title" id="verify-email-title">Confirmá tu mail</h1>
        <p>Abrí el link que te mandamos a <strong>{email}</strong> para entrar a la app.</p>
        <p className="muted small">Si no lo encontrás, revisá la carpeta de spam o pedí otro link.</p>
        {status && <p className="small" role="status">{status}</p>}
        {error && <p className="error small" role="alert">{error}</p>}
        <button className="btn btn--primary" disabled={busy} onClick={() => run(async () => {
          await reload();
          setStatus("Si seguís acá, volvé a abrir el link del mail o pedí otro.");
        })}>Ya confirmé mi mail</button>
        <button className="btn" disabled={busy} onClick={() => run(async () => {
          const res = await authClient.sendVerificationEmail({ email, callbackURL }).catch(() => null);
          if (!res || res.error) throw new Error("No pudimos reenviar el mail. Probá en un rato.");
          setStatus("Pedimos otro link. Si tarda en llegar, revisá la carpeta de spam.");
        })}>Reenviar mail</button>
        <button className="btn btn--ghost" disabled={busy} onClick={() => run(async () => {
          const res = await authClient.signOut().catch(() => null);
          if (!res || res.error) throw new Error("No pudimos cerrar la sesión. Probá de nuevo.");
          await reload();
        })}>Cerrar sesión</button>
      </section>
    </main>
  );
}
