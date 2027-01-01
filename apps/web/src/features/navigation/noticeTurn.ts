import { useLayoutEffect, useSyncExternalStore } from "react";

/**
 * Un cartel a la vez. Con varios juntos (instalar la app, tapar fotos explícitas, activar avisos) la mitad de la
 * pantalla del celu eran carteles. Gana el primero de esta lista; los demás esperan a que se conteste.
 */
const ORDER = ["explicit", "install", "notify"] as const;
type Notice = (typeof ORDER)[number];

const waiting = new Set<Notice>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

function change(notice: Notice, wants: boolean) {
  if (wants) waiting.add(notice);
  else waiting.delete(notice);
  for (const listener of listeners) listener();
}

/** `wants`: el cartel tiene algo para mostrar. Devuelve si le toca. */
export function useNoticeTurn(notice: Notice, wants: boolean) {
  useLayoutEffect(() => {
    if (!wants) return;
    change(notice, true);
    return () => change(notice, false);
  }, [notice, wants]);
  return useSyncExternalStore(subscribe, () => wants && ORDER.find((other) => waiting.has(other)) === notice);
}
