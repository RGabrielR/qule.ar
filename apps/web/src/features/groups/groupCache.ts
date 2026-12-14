import type { GroupInfo, GroupMessage } from "../../api";

/**
 * Lo último que se vio de cada grupo, en memoria mientras la app está abierta. Al volver a un grupo se muestra
 * enseguida y se actualiza por detrás con lo que diga el servidor. No se guarda en el dispositivo: al cerrar la
 * app o la sesión, se pierde.
 */
export type CachedHistory = { messages: GroupMessage[]; queued: GroupMessage[]; hasMore: boolean };
type Entry = { info?: GroupInfo; history?: CachedHistory };

const MAX_GROUPS = 20;
const MAX_MESSAGES = 50;
const cache = new Map<string, Entry>();

/** scope: la persona y el grupo (cambia si se entra con otra cuenta). */
export function cachedGroup(scope: string): Entry | undefined {
  return cache.get(scope);
}

export function rememberGroup(scope: string, update: Entry) {
  const entry = { ...cache.get(scope), ...update };
  if (update.history) {
    const { messages, hasMore } = update.history;
    entry.history = {
      ...update.history,
      // Solo lo último: al volver, se pide igual el historial actualizado
      messages: messages.slice(-MAX_MESSAGES),
      hasMore: hasMore || messages.length > MAX_MESSAGES,
    };
  }
  cache.delete(scope);
  cache.set(scope, entry);
  if (cache.size > MAX_GROUPS) cache.delete(cache.keys().next().value!);
}

export function forgetGroup(scope: string) {
  cache.delete(scope);
}
