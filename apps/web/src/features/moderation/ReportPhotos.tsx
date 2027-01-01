import { useState } from "react";
import type { Report } from "./types";

/** Niveles pixelados que manda el servidor; el siguiente es la foto nítida (PIXEL_LEVELS en routes/admin.ts). */
const LEVELS = 3;
const STEP_TEXT = ["Muy pixelada", "Pixelada", "Casi nítida", "Nítida"];
const MAX_REPORTS = 3;
const MAX_CAPTURES = 12;

/**
 * Las fotos de los reportes de una tarjeta, pixeladas. Cada toque la muestra un poco más nítida, así quien modera
 * ve lo mínimo para decidir y no se encuentra de golpe con algo fuerte. Verla nítida queda en el Registro.
 * Las de reportes por menores no llegan (el servidor no las manda).
 */
export function ReportPhotos({ reports }: { reports: Report[] }) {
  // Varios reportes del mismo mensaje traen la misma foto: va una sola vez
  const seen = new Set<string>();
  const list = reports.filter((r) => {
    const key = r.messageId ?? r.id;
    if (r.photos === 0 || seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, MAX_REPORTS);
  // Las capturas son una por reporte: cada persona adjunta la suya
  const captures = reports.filter((r) => r.capture === "ver").slice(0, MAX_CAPTURES);
  const restricted = reports.some((r) => r.capture === "sin permiso");
  if (!list.length && !captures.length) return restricted ? <RestrictedCapture /> : null;
  return (
    <div className="rphotos">
      <p className="muted small">Las fotos arrancan pixeladas. Tocá una para verla un poco más; si la ves nítida, queda en el Registro.</p>
      <div className="rphotos__grid">
        {list.flatMap((r) => Array.from({ length: r.photos }, (_, n) => <ReportPhoto key={`${r.id}:${n}`} path={`${encodeURIComponent(r.id)}/photos/${n}`} name={`Foto ${n + 1}`} />))}
        {captures.map((r, n) => <ReportPhoto key={`${r.id}:captura`} path={`${encodeURIComponent(r.id)}/capture`} name={`Captura ${n + 1}`} capture />)}
      </div>
      {captures.length > 0 && <p className="muted small">Las capturas las adjuntó quien reportó y pueden mostrar quién es. No lo cuentes.</p>}
      {restricted && <RestrictedCapture />}
    </div>
  );
}

function RestrictedCapture() {
  return <p className="muted small">Hay una captura adjunta. La puede ver quien tiene el permiso Verificar fotos.</p>;
}

function ReportPhoto({ path, name, capture = false }: { path: string; name: string; capture?: boolean }) {
  const [level, setLevel] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const clear = level >= LEVELS;
  const label = clear ? `${name}, nítida` : `${name}, ${STEP_TEXT[level].toLowerCase()}. Tocá para verla más nítida`;
  return (
    <button type="button" className={`rphoto${capture ? " rphoto--capture" : ""}${clear ? " rphoto--clear" : ""}`} disabled={clear || loading || failed} aria-label={label}
      onClick={() => { setLoading(true); setLevel((l) => l + 1); }}>
      {failed ? <span className="muted small">No se pudo cargar</span> : (
        <img src={`/api/admin/reports/${path}?nivel=${level}`} alt="" draggable={false}
          onLoad={() => setLoading(false)} onError={() => { setLoading(false); setFailed(true); }} />
      )}
      <span className="rphoto__step small" aria-hidden="true">{loading && !failed ? "…" : STEP_TEXT[level]}</span>
    </button>
  );
}
