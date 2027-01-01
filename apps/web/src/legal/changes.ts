import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2026-12-31",
  items: [
    "Tu usuario: podés elegir un @ único para compartir tu perfil y que te encuentren. Es opcional y se elige una sola vez.",
    "Si borrás tu cuenta, ese usuario queda reservado para que nadie más lo use, sin guardar de quién era.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
