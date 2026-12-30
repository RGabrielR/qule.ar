import { useState } from "react";
import type { Report } from "./types";

/** Niveles pixelados que manda el servidor; el siguiente es la foto nítida (PIXEL_LEVELS en routes/admin.ts). */
const LEVELS = 3;
const STEP_TEXT = ["Muy pixelada", "Pixelada", "Casi nítida", "Nítida"];
const MAX_REPORTS = 3;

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
  if (!list.length) return null;
  return (
    <div className="rphotos">
      <p className="muted small">Las fotos arrancan pixeladas. Tocá una para verla un poco más; si la ves nítida, queda en el Registro.</p>
      <div className="rphotos__grid">
        {list.flatMap((r) => Array.from({ length: r.photos }, (_, n) => <ReportPhoto key={`${r.id}:${n}`} reportId={r.id} n={n} />))}
      </div>
    </div>
  );
}

function ReportPhoto({ reportId, n }: { reportId: string; n: number }) {
  const [level, setLevel] = useState(0);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const clear = level >= LEVELS;
  const label = clear ? `Foto ${n + 1}, nítida` : `Foto ${n + 1}, ${STEP_TEXT[level].toLowerCase()}. Tocá para verla más nítida`;
  return (
    <button type="button" className="rphoto" disabled={clear || loading || failed} aria-label={label}
      onClick={() => { setLoading(true); setLevel((l) => l + 1); }}>
      {failed ? <span className="muted small">No se pudo cargar</span> : (
        <img src={`/api/admin/reports/${encodeURIComponent(reportId)}/photos/${n}?nivel=${level}`} alt="" draggable={false}
          onLoad={() => setLoading(false)} onError={() => { setLoading(false); setFailed(true); }} />
      )}
      <span className="rphoto__step small" aria-hidden="true">{loading && !failed ? "…" : STEP_TEXT[level]}</span>
    </button>
  );
}
