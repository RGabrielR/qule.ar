import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2026-12-22",
  items: [
    "Tapar fotos explícitas ahora también sirve en los grupos. Para eso, el mismo modelo que revisa las fotos de perfil, en nuestro servidor, revisa las de los grupos y las que se mandan ahí. Las de los mensajes privados y los álbumes no se revisan.",
    "Al reportar a alguien podés adjuntar una captura. La guardamos cifrada, solo la ve quien tiene permiso para eso en moderación, y se borra si el reporte se descarta.",
    "Los grupos que quedan con una sola persona y sin mensajes durante 14 días también se cierran. A esa persona le avisamos dos días antes.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
