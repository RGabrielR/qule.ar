import { useEffect, useState } from "react";
import { api, ApiError, upload, type AgeCheck } from "../../api";

const fmt = (iso: string) => new Date(iso).toLocaleDateString("es-AR", { day: "numeric", month: "long" });

/**
 * Verificar la edad con un documento, en la pantalla de cuenta suspendida. Solo aparece si la suspensión es porque
 * parece menor (lo decide el servidor, ver apps/api/src/ageDocument.ts). Es opcional.
 */
export function AgeCheckCard({ onGone }: { onGone: () => Promise<void> | void }) {
  const [check, setCheck] = useState<AgeCheck | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api<AgeCheck | null>("/appeal/age").then(setCheck).catch(() => {});
  }, []);

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function run(fn: () => Promise<AgeCheck>) {
    setBusy(true);
    setError("");
    try {
      setCheck(await fn());
      setFile(null);
    } catch (e) {
      setError((e as Error).message);
      // La suspensión terminó o la foto ya se revisó: se vuelve a cargar lo que corresponda
      if (e instanceof ApiError && [400, 404, 409].includes(e.status)) {
        await onGone();
        await api<AgeCheck | null>("/appeal/age").then(setCheck).catch(() => {});
      }
    }
    setBusy(false);
  }

  if (!check) return null;
  const canSend = (check.status === "available" || check.status === "rejected") && check.attemptsLeft > 0;
  return (
    <section className="stack agecheck" aria-labelledby="agecheck-title">
      <h3 id="agecheck-title">Verificar tu edad</h3>
      {check.status === "pending" && (
        <>
          <p className="small"><b>Recibimos tu foto{check.submittedAt && ` el ${fmt(check.submittedAt)}`}.</b> La va a mirar una persona del equipo. La respuesta la vas a leer acá y te avisamos por mail.</p>
          <button type="button" className="btn" disabled={busy} onClick={() => run(() => api<AgeCheck>("/appeal/age", { method: "DELETE" }))}>
            {busy ? "Borrando…" : "Borrar la foto"}
          </button>
        </>
      )}
      {check.status === "approved" && <p className="small">{check.response}</p>}
      {check.status === "rejected" && <p className="small"><b>No pudimos confirmar tu edad.</b> {check.response}</p>}
      {check.status === "available" && check.response && <p className="small">{check.response}</p>}
      {check.status === "rejected" && !canSend && <p className="muted small">Ya no te quedan intentos. Si creés que es un error, pedí una revisión.</p>}
      {canSend && (
        <>
          <p className="small">Si tenés 18 años o más, podés mandarnos una foto de tu DNI, pasaporte u otro documento.</p>
          <ul className="small agecheck__tips">
            <li>Se tienen que ver <b>tu foto y tu fecha de nacimiento</b>.</li>
            <li>Tapá el resto: nombre, número, número de trámite, domicilio y códigos. No importa si el nombre no es el que usás.</li>
          </ul>
          <p className="muted small">
            Es opcional. La ve solo quien del equipo verifica edades, y <b>la borramos cuando te respondemos</b>. Guardamos el resultado, no la foto.
            Al mandarla aceptás que la usemos para esto. Más en la <a href="/privacidad" target="_blank" rel="noreferrer">Política de privacidad</a>.
          </p>
          <label className="field">
            <span>Foto del documento (JPG, PNG o WebP)</span>
            <input className="input" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
              onChange={(e) => { setError(""); setFile(e.target.files?.[0] ?? null); }} />
          </label>
          {preview && <img className="agecheck__preview" src={preview} alt="La foto que vas a mandar" />}
          <button type="button" className="btn btn--primary" disabled={busy || !file} onClick={() => file && run(() => upload<AgeCheck>("/appeal/age", file))}>
            {busy ? "Mandando…" : "Mandar foto"}
          </button>
          {check.attemptsLeft < 3 && <p className="muted small">{check.attemptsLeft === 1 ? "Te queda 1 intento." : `Te quedan ${check.attemptsLeft} intentos.`}</p>}
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
