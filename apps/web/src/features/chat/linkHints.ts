/** Acortadores conocidos: el link no muestra adónde lleva. */
const SHORTENERS = new Set([
  "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly", "rebrand.ly", "shorturl.at",
  "rb.gy", "t.ly", "s.id", "tiny.cc", "lnkd.in", "acortar.link", "bitly.ws",
]);

/**
 * Señales para mirar un link con más cuidado. No bloquean nada: se muestran en el diálogo antes de abrirlo.
 * Se calculan en el teléfono, sin preguntarle nada a nadie.
 */
export function linkHints(url: URL) {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  const hints: string[] = [];
  if (SHORTENERS.has(host.replace(/^www\./, ""))) {
    hints.push("Es un link acortado: no se ve adónde lleva de verdad.");
  }
  if (host.split(".").some((label) => label.startsWith("xn--"))) {
    hints.push("La dirección tiene letras de otro alfabeto que pueden imitar a un sitio conocido.");
  }
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) {
    hints.push("La dirección es un número en vez de un nombre: los sitios conocidos no se ven así.");
  }
  if (url.protocol === "http:") {
    hints.push("La conexión no es segura: no pongas contraseñas ni datos ahí.");
  }
  return hints;
}
