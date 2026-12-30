/**
 * La lluvia de estrellitas de Año Nuevo: caen despacio detrás de todo lo que haya en su contenedor (.anio-nuevo).
 * Es solo adorno: los lectores de pantalla no la leen y no se puede tocar. Dónde cae cada una, su tamaño y su ritmo
 * están en styles.css. Si la persona pidió menos movimiento, quedan quietas, como un cielo.
 */
const STARS = Array.from({ length: 14 }, (_, i) => i);

export function FallingStars() {
  return (
    <div className="falling-stars" aria-hidden="true">
      {STARS.map((i) => <i key={i} />)}
    </div>
  );
}
