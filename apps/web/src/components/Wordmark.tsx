import { APP_NAME } from "../brand";
import christmasHat from "../../brand/gorro-navidad.svg";
import topHat from "../../brand/galera-anio-nuevo.svg";
import { IS_STAGING } from "../staging";
import { isChristmasSeason, isNewYear } from "../features/awareness/christmas";

/**
 * El logo en texto, como en docs/marca: el nombre en crema y el dominio (".ar") con el degradé del mate.
 * Cuando haya logo nuevo, se cambia acá y en todas las pantallas a la vez.
 */
export function Wordmark({ big = false }: { big?: boolean }) {
  const dot = APP_NAME.lastIndexOf(".");
  const base = dot > 0 ? APP_NAME.slice(0, dot) : APP_NAME;
  // Del 20/12 al 6/1, la primera letra lleva gorro de Papá Noel; el 31 y el 1, una galera (apps/web/brand)
  const first = isChristmasSeason() ? (
    <span className="wordmark__first">{base[0]}<img className="wordmark__hat" src={isNewYear() ? topHat : christmasHat} alt="" width={480} height={380} /></span>
  ) : base[0];
  const name = (
    <>
      {first}{base.slice(1)}
      {dot > 0 && <span className="wordmark__tld">{APP_NAME.slice(dot)}</span>}
    </>
  );
  // Mientras la app esté en beta, se dice al lado del nombre. En staging dice "staging", para no confundirla con la de verdad
  const beta = IS_STAGING ? <span className="beta beta--staging">staging</span> : <span className="beta">beta</span>;
  return big ? (
    <h1 className="wordmark wordmark--big">{name} {beta}</h1>
  ) : (
    <span className="wordmark">{name} {beta}</span>
  );
}
