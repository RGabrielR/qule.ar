import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2026-12-19",
  items: [
    "Al reportar a alguien podés adjuntar una captura. La guardamos cifrada, solo la ve quien tiene permiso para eso en moderación, y se borra si el reporte se descarta.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
