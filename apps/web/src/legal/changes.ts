import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2027-01-06",
  items: [
    "Números de la app: para saber qué mejorar, contamos cuánta gente entra, con qué tropieza y cuánto tardan las pantallas. Guardamos solo los totales, sin ningún dato que diga quién es quién.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
