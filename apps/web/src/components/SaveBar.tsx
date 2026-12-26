import type { ReactNode } from "react";

/**
 * Los botones de guardar de un formulario largo. Con cambios sin guardar quedan fijos abajo, sin tener que bajar hasta el
 * final. El error va acá adentro: si apareciera arriba del botón, con la barra fija no se vería.
 */
export function SaveBar({ pinned, error, children }: { pinned: boolean; error?: string; children: ReactNode }) {
  return (
    <div className={`savebar${pinned ? " savebar--pinned" : ""}`}>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="row">{children}</div>
    </div>
  );
}
