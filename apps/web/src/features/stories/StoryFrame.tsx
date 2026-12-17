import type { ReactNode } from "react";

/**
 * Marco 9:16 compartido por el visor y la cámara. Queda centrado y encajado en el contenedor (.story-camera__stage o
 * .story-pager__slide, que miden con container-type: size): así la foto o el video nunca se recortan por accidente.
 * `cover` recorta lo que sobra (cámara en vivo, que después se captura con el mismo recorte centrado 9:16);
 * `contain` muestra todo (vista previa de archivo o captura, y el visor de fotos).
 */
export function StoryFrame({
  fit,
  className = "",
  children,
}: {
  fit: "cover" | "contain";
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`story-frame story-frame--${fit}${className ? ` ${className}` : ""}`}>
      {children}
    </div>
  );
}
