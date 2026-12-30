/**
 * Si se muestran las respuestas sugeridas en los chats privados. Como el tema y las frases guardadas, queda en este
 * dispositivo. Vienen apagadas: se guarda solo si alguien las prende.
 */
const KEY = "mortero:respuestas-sugeridas";

export function repliesEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) === "si";
  } catch {
    return false;
  }
}

export function setRepliesEnabled(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, "si");
    else localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento (modo privado): quedan apagadas al abrir la app de nuevo */
  }
}
