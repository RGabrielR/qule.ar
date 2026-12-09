import type { ParaYa } from "../../api";
import { FlameIcon } from "../../components/Icons";

/** ¿Sigue activo? La grilla puede llevar un rato en pantalla, y el aviso dura media hora. */
export const isActive = (x: ParaYa | null | undefined): x is ParaYa => Boolean(x && new Date(x.until).getTime() > Date.now());

export const minutesLeft = (x: ParaYa) => Math.max(1, Math.ceil((new Date(x.until).getTime() - Date.now()) / 60_000));

/** El signito en la foto de la grilla. */
export function ParaYaMark({ value }: { value: ParaYa | null | undefined }) {
  if (!isActive(value)) return null;
  return <span className="paraya-mark" role="img" aria-label="Está para ya" title="Está para ya"><FlameIcon size={14} /></span>;
}
