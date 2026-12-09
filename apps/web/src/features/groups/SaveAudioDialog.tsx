import { useEffect, useState } from "react";
import { ApiError } from "../../api";
import { DialogFocus } from "../../components/DialogFocus";
import { useSheetExit } from "../../components/useSheetExit";

/**
 * Guardar o compartir una nota de voz. El video se prepara al abrir y se comparte con otro toque: iOS solo deja
 * compartir justo después de un toque, y armarlo puede tardar unos segundos.
 */
export function SaveAudioDialog({ src, onClose }: { src: string; onClose: () => void }) {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const { close, backdrop } = useSheetExit(onClose);

  useEffect(() => {
    const controller = new AbortController();
    let objectUrl = "";
    setError("");
    void (async () => {
      try {
        const res = await fetch(src, { credentials: "include", signal: controller.signal });
        if (!res.ok) throw new ApiError(res.status, (await res.json().catch(() => ({}))).error ?? "Este audio ya no está disponible.");
        const video = new File([await res.blob()], "audio-qule-ar.mp4", { type: "video/mp4" });
        if (controller.signal.aborted) return;
        objectUrl = URL.createObjectURL(video);
        setUrl(objectUrl);
        setFile(video);
      } catch (err) {
        if (controller.signal.aborted) return;
        setError(err instanceof ApiError ? err.message : "No se pudo preparar el audio. Probá de nuevo.");
      }
    })();
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [src, attempt]);

  const canShare = Boolean(file && navigator.canShare?.({ files: [file] }));

  async function share() {
    try {
      await navigator.share({ files: [file!] });
      close();
    } catch (err) {
      if (!(err instanceof DOMException && err.name === "AbortError")) setError("No se pudo compartir. Probá con Guardar.");
    }
  }

  return (
    <div className="sheet-backdrop" {...backdrop}>
      <div className="sheet" role="dialog" aria-modal aria-labelledby="save-audio-title" onClick={(event) => event.stopPropagation()}>
        <DialogFocus onClose={close} />
        <h2 id="save-audio-title">Guardar o compartir audio</h2>
        <p className="muted">Se guarda como un video con la marca de qule.ar, tu nombre, el código de tu cuenta y la fecha.</p>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="row">
          {file ? <>
            <a className="btn" href={url} download={file.name}>Guardar</a>
            {canShare && <button type="button" className="btn btn--primary" onClick={share}>Compartir</button>}
          </> : <>
            <button type="button" className="btn" onClick={() => close()}>Cancelar</button>
            {error ? <button type="button" className="btn btn--primary" onClick={() => setAttempt((n) => n + 1)}>Reintentar</button>
              : <button type="button" className="btn btn--primary" disabled>Preparando…</button>}
          </>}
        </div>
      </div>
    </div>
  );
}
