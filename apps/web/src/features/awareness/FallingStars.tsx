import { FALLING_STARS } from "@mortero/shared/chatTheme";
import { memo } from "react";
import { reactionSrc } from "../../reactions";

/**
 * La lluvia de estrellitas de Año Nuevo: caen despacio detrás de todo lo que haya en su contenedor (.anio-nuevo).
 * En un chat con tema (features/chatTheme) caen también, o en su lugar, las reacciones elegidas: `kinds`, por turno.
 * Es solo adorno: los lectores de pantalla no la leen y no se puede tocar. Dónde cae cada una, su tamaño y su ritmo
 * están en styles.css. Si la persona pidió menos movimiento, quedan quietas, como un cielo.
 */
const STARS = Array.from({ length: 14 }, (_, i) => i);

const ONLY_STARS = [FALLING_STARS];

export const FallingStars = memo(function FallingStars({ kinds = ONLY_STARS }: { kinds?: readonly string[] }) {
  return (
    <div className="falling-stars" aria-hidden="true">
      {STARS.map((i) => {
        const kind = kinds[i % kinds.length];
        return kind === FALLING_STARS ? <i key={i} />
          : <i key={i} className="falling-icon"><img src={reactionSrc(kind)} alt="" draggable={false} /></i>;
      })}
    </div>
  );
});
