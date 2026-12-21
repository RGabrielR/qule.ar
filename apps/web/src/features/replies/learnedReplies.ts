import { learnedFor, learnReply, type Habit } from "@mortero/shared/replyLearning";
import type { ChatLine } from "@mortero/shared/replySuggestions";
import { repliesEnabled } from "./replyPreference";

/**
 * Lo que se aprendió de las respuestas de esta cuenta. Vive solo en este dispositivo: no se manda al servidor ni se
 * escribe en ningún registro. Qué se guarda y qué no está en packages/shared/src/replyLearning.ts.
 *
 * Es de una sola cuenta (`owner`): si entra otra, no lo ve y lo pisa. Y se borra cuando termina la sesión: al cerrarla,
 * al borrar la cuenta o si venció.
 */
const KEY = "mortero:respuestas-aprendidas";

function load(owner: string): Habit[] {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as { owner?: unknown; habits?: unknown } | null;
    if (saved?.owner !== owner || !Array.isArray(saved.habits)) return [];
    return saved.habits.filter((h): h is Habit => typeof h?.kind === "string" && typeof h.key === "string"
      && Number.isFinite(h.times) && Number.isFinite(h.last) && (h.text === undefined || typeof h.text === "string"));
  } catch {
    return [];
  }
}

/** Las respuestas que la persona suele mandar para cada tipo de mensaje. */
export function learnedReplies(owner: string): (kind: string) => string[] {
  const habits = load(owner);
  return (kind) => learnedFor(habits, kind);
}

/** Se llama al mandar un mensaje. Con las sugerencias apagadas no se aprende nada. */
export function rememberReply(owner: string, chat: string, lines: ChatLine[], reply: string) {
  if (!repliesEnabled()) return;
  const habits = load(owner);
  const next = learnReply(habits, lines, reply, chat);
  if (next === habits) return;
  try {
    localStorage.setItem(KEY, JSON.stringify({ owner, habits: next }));
  } catch {
    /* sin almacenamiento (modo privado): no se aprende */
  }
}

export function hasLearned(owner: string): boolean {
  return load(owner).length > 0;
}

export function forgetReplies() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* sin almacenamiento no hay nada guardado */
  }
}

// Al cerrar sesión, borrar la cuenta o si la sesión venció (ver closeSocket en api.ts)
window.addEventListener("mortero:session-ended", forgetReplies);
