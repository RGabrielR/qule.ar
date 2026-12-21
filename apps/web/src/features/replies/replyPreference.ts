/**
 * Si se muestran las respuestas sugeridas en los chats privados. Como el tema y las frases guardadas, queda en este
 * dispositivo. Vienen prendidas: se guarda solo si alguien las apaga.
 */
const KEY = "mortero:respuestas-sugeridas";

export function repliesEnabled(): boolean {
  try {
    return localStorage.getItem(KEY) !== "no";
  } catch {
    return true;
  }
}

export function setRepliesEnabled(on: boolean) {
  try {
    if (on) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, "no");
  } catch {
    /* sin almacenamiento (modo privado): vuelven a aparecer al abrir la app de nuevo */
  }
}
