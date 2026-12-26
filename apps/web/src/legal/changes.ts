import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2026-12-23",
  items: [
    "Si suspendemos tu cuenta porque parece de una persona menor, podés verificar tu edad con una foto de un documento. Es opcional, la guardamos cifrada mientras tengas la cuenta y podés pedir que la borremos.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
