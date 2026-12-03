import { APP_NAME } from "../brand";

/**
 * El logo en texto, como en docs/marca: el nombre en crema y el dominio (".ar") con el degradé del mate.
 * Cuando haya logo nuevo, se cambia acá y en todas las pantallas a la vez.
 */
export function Wordmark({ big = false }: { big?: boolean }) {
  const dot = APP_NAME.lastIndexOf(".");
  const name = (
    <>
      {dot > 0 ? APP_NAME.slice(0, dot) : APP_NAME}
      {dot > 0 && <span className="wordmark__tld">{APP_NAME.slice(dot)}</span>}
    </>
  );
  // Mientras la app esté en beta, se dice al lado del nombre
  const beta = <span className="beta">beta</span>;
  return big ? (
    <h1 className="wordmark wordmark--big">{name} {beta}</h1>
  ) : (
    <span className="wordmark">{name} {beta}</span>
  );
}
