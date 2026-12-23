import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2026-12-22",
  items: [
    "Historias: fotos que sacás con la cámara o elegís del dispositivo, visibles para la comunidad habilitada durante 24 horas y después se borran. Se pueden reportar y moderación puede revisarlas.",
    "Si reaccionás a una historia, quien la publicó ve tu nombre y tu reacción. Si la respondés, le llega por mensaje privado.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
