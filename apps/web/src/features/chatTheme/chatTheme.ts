import { FALLING_STARS, MAX_FALLING, type ChatTheme } from "@mortero/shared/chatTheme";
import { CHAT_COLOR_LABELS, DEFAULT_CHAT_COLOR, type ChatColorName } from "../../brand";
import { MESSAGE_REACTIONS } from "../../reactions";

export const CHAT_COLORS = Object.keys(CHAT_COLOR_LABELS) as ChatColorName[];

/** Lo que puede caer de fondo: las estrellitas y las reacciones a mensajes. */
export const FALLING_OPTIONS: readonly { kind: string; label: string }[] = [{ kind: FALLING_STARS, label: "Estrellitas" }, ...MESSAGE_REACTIONS];

/**
 * Deja solo lo que esta versión de la app conoce (lo guardado puede ser de otra versión). Clásico y sin nada que caiga
 * es lo mismo que no tener tema: null.
 */
export function cleanChatTheme(value: unknown): ChatTheme | null {
  const { color, falling } = (value ?? {}) as Partial<ChatTheme>;
  const theme = {
    color: CHAT_COLORS.find((name) => name === color) ?? DEFAULT_CHAT_COLOR,
    falling: Array.isArray(falling) ? FALLING_OPTIONS.map((o) => o.kind).filter((kind) => falling.includes(kind)).slice(0, MAX_FALLING) : [],
  };
  return theme.color === DEFAULT_CHAT_COLOR && !theme.falling.length ? null : theme;
}

/** Las clases que visten al chat, con un espacio adelante. */
export const chatThemeClass = (theme: ChatTheme | null) => (theme ? ` chat--themed chat-color-${theme.color}` : "");

// El tema de un chat privado queda solo en este dispositivo: la otra persona no lo ve ni se entera. Va por cuenta, por
// si dos personas usan el mismo dispositivo.
const key = (userId: string | undefined, conversationId: string) => `qule:tema-chat:${userId ?? ""}:${conversationId}`;

export function savedChatTheme(userId: string | undefined, conversationId: string): ChatTheme | null {
  try {
    return cleanChatTheme(JSON.parse(localStorage.getItem(key(userId, conversationId)) ?? "null"));
  } catch {
    return null;
  }
}

export function saveChatTheme(userId: string | undefined, conversationId: string, theme: ChatTheme | null) {
  try {
    if (theme) localStorage.setItem(key(userId, conversationId), JSON.stringify(theme));
    else localStorage.removeItem(key(userId, conversationId));
  } catch {
    // Sin acceso al almacenamiento (modo privado): vale hasta salir del chat
  }
}
