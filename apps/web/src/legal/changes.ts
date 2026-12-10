import { TERMS_VERSION } from "./version";

/**
 * Resumen corto de lo que cambió en la última versión de los términos y la política de privacidad. Se muestra en el
 * cartel que pide aceptarlos, para que nadie tenga que comparar los textos enteros.
 * Al subir TERMS_VERSION, actualizá también este resumen: si la versión no coincide, el cartel no lo muestra.
 */
const LAST_CHANGES = {
  version: "2026-12-09",
  items: [
    "Si una foto de perfil muestra desnudos explícitos, se ve borrosa para quien eligió taparlas. No es una sanción, y si creés que es un error podés pedir que la revisen.",
    "Quien crea un grupo lo administra y puede sumar gente para moderarlo.",
    "Cuando nadie del equipo llega a tiempo, la app puede tomar medidas sola, pero siempre las revisa una persona. Si creés que nos equivocamos con tu cuenta, podés pedir una revisión desde la app.",
    "Los audios de los grupos: el micrófono se usa solo mientras grabás, y no los transcribimos ni analizamos tu voz.",
    "Podés sumar tu Instagram y tu X al perfil. Los ve quien pueda ver tu perfil.",
    "Las fotos privadas llevan el nombre de quien las mira, también si se guardan.",
    "Las cuentas nuevas con mail tienen que confirmarlo.",
    "Ya hay un mail para lo privado: privacidad@qule.ar.",
  ],
};

export const TERMS_CHANGES: string[] = LAST_CHANGES.version === TERMS_VERSION ? LAST_CHANGES.items : [];
