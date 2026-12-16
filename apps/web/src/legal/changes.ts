import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2026-12-16",
  items: [
    "Para ya: si avisás que estás con ganas ahora, el aviso, el texto y las fotos se ven durante media hora y después se borran.",
    "El buzón de sugerencias, en Yo: guardamos lo que escribís, pero no quién lo mandó.",
    "Podés avisar si una foto de perfil explícita quedó sin tapar. La revisa una persona.",
    "Los grupos que se quedan sin integrantes, o en los que nadie escribe en 90 días, se cierran solos. A quien los administra le avisamos una semana antes.",
    "Historias: fotos que sacás con la cámara o elegís del dispositivo, visibles para la comunidad habilitada durante 24 horas y después se borran. Se pueden reportar y moderación puede revisarlas.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
