import mate from "../../../brand/icono.svg";

/** Dos mates que brindan a las 12, arriba del saludo. Con movimiento reducido quedan quietos, ya juntos. */
export function MatesToast() {
  return (
    <div className="mates-toast" aria-hidden>
      <img src={mate} alt="" />
      <img src={mate} alt="" />
    </div>
  );
}
