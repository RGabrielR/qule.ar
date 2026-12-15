import { useState } from "react";

export function VoicePlayer({ src, label = "Nota de voz" }: { src: string; label?: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <audio className="voice-player" controls preload="none" src={src} aria-label={label} onError={() => setFailed(true)} />
      {failed && <p className="muted small" role="status">No se pudo reproducir el audio.</p>}
    </>
  );
}
