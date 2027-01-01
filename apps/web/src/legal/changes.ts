import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2026-12-23",
  items: [
    "Si hay indicios concretos de un posible delito, como una amenaza, conservamos los datos necesarios aunque borres tu cuenta: hasta 90 días si nadie revisó el reporte, un año si se confirmó y hasta 3 si hay una denuncia. Quedan cifrados y nadie los ve en la app.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
