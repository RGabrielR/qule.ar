/**
 * Cómo se agrega la app a la pantalla de inicio en iPhone y iPad. No hay un botón que lo haga (Apple no da ninguno),
 * así que se explican los pasos, que cambian según el navegador y la versión.
 */

type Browser = Pick<Navigator, "userAgent" | "platform" | "maxTouchPoints">;

/** El iPad se presenta como una Mac: se lo reconoce porque tiene pantalla táctil. */
const isIPad = (n: Browser) => /ipad/i.test(n.userAgent) || (n.platform === "MacIntel" && n.maxTouchPoints > 1);
export const isIOS = (n: Browser = navigator) => /iphone|ipod/i.test(n.userAgent) || isIPad(n);

export const isStandalone = () =>
  window.matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** Lo que hay que tocar, en orden. */
export function installSteps(n: Browser = navigator): string[] {
  const ua = n.userAgent;
  const safari = !/CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\//.test(ua);
  // Desde iOS 26 el sistema se presenta como iOS 18: la versión que vale es la de Safari ("Version/26.0")
  const version = Number(/Version\/(\d+)/.exec(ua)?.[1] ?? 0);
  if (!safari || version < 26) return ["Compartir", "Agregar a inicio"];
  // En iPhone, Compartir quedó adentro del menú de la barra (tres puntos en iOS 26, unas rayitas en iOS 27); en iPad no
  return isIPad(n) ? ["Compartir", "Ver más", "Agregar a inicio"] : ["el menú al lado de la dirección", "Compartir", "Ver más", "Agregar a inicio"];
}

/** Los pasos en una frase: "Compartir, Ver más y Agregar a inicio". */
export function installStepsText(steps = installSteps()) {
  return `${steps.slice(0, -1).join(", ")} y ${steps.at(-1)}`;
}
