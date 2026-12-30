/**
 * Una lluvia corta de estrellitas por delante de la pantalla: a las 12 y cuando alguien brinda (ToastShower). Cae una
 * vez y se termina. Es solo adorno: no se puede tocar, los lectores de pantalla no la leen, y con movimiento reducido
 * no sale. Dónde cae cada una está en styles.css.
 */
const STARS = Array.from({ length: 18 }, (_, i) => i);

export function StarShower() {
  return (
    <div className="star-shower anio-nuevo" aria-hidden="true">
      {STARS.map((i) => <i key={i} />)}
    </div>
  );
}
