import type { PaQulear } from "../../api";
import { FlameIcon } from "../../components/Icons";

/** ¿Sigue activo? La grilla puede llevar un rato en pantalla, y el aviso dura media hora. */
export const isActive = (x: PaQulear | null | undefined): x is PaQulear => Boolean(x && new Date(x.until).getTime() > Date.now());

export const minutesLeft = (x: PaQulear) => Math.max(1, Math.ceil((new Date(x.until).getTime() - Date.now()) / 60_000));

/** El signito en la foto de la grilla. */
export function PaQulearMark({ value }: { value: PaQulear | null | undefined }) {
  if (!isActive(value)) return null;
  return <span className="paq-mark" role="img" aria-label="Está pa' qulear" title="Está pa' qulear"><FlameIcon size={14} /></span>;
}
