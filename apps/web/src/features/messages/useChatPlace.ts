import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { useReturning } from "../navigation/pageTransition";

/** El primer mensaje que se veía al salir del chat y a qué altura de la lista estaba. */
type Place = { id: string; top: number };

// En memoria, como el resto de las posiciones (ver viewMemory.ts): al recargar la app se empieza por el final.
const places = new Map<string, Place>();

/**
 * Dónde había quedado este chat, si se está volviendo a él (de un perfil, de los detalles del grupo). Al abrirlo desde
 * la lista, o si estaba al final, no hay nada que recordar: se muestra lo último, como siempre.
 */
export function useReturnPlace(scope: string) {
  const returning = useReturning();
  const [place] = useState(() => (returning ? places.get(scope) : undefined));
  return place;
}

/**
 * Deja la lista del chat en `place` y, al salir, guarda dónde quedó.
 *
 * `prefix`: con qué empieza el id de cada mensaje en la página ("gm-" o "dm-").
 * `loaded`: si ya llegó el historial del servidor.
 * `find`: trae el mensaje si no está entre los cargados. Devuelve si lo encontró; si no, se va al final.
 */
export function useChatPlace({ scope, place, listRef, prefix, loaded, atEnd, find, toEnd }: {
  scope: string;
  place: Place | undefined;
  listRef: RefObject<HTMLDivElement | null>;
  prefix: string;
  loaded: boolean;
  atEnd: () => boolean;
  find: (messageId: string) => Promise<boolean>;
  toEnd: () => void;
}) {
  const pending = useRef(place);

  // Después de cada cambio, hasta que aparece el mensaje: se acomoda antes de que se vea
  useLayoutEffect(() => {
    const target = pending.current;
    const list = listRef.current;
    const el = target && document.getElementById(prefix + target.id);
    if (!target || !list || !el) return;
    pending.current = undefined;
    list.scrollTop += el.getBoundingClientRect().top - list.getBoundingClientRect().top - target.top;
  });

  const search = useEffectEvent(async (isCurrent: () => boolean) => {
    if (!place || document.getElementById(prefix + place.id)) return;
    pending.current = place;
    const found = await find(place.id);
    if (!isCurrent() || !pending.current) return;
    if (found || !loaded) return;
    pending.current = undefined;
    toEnd();
  });
  // Al entrar, y otra vez con el historial: si mientras tanto llegaron muchos mensajes, el que se veía ya no está
  useEffect(() => {
    let current = true;
    void search(() => current);
    return () => { current = false; };
  }, [loaded]);

  const leftAtEnd = useEffectEvent(atEnd);
  useLayoutEffect(() => {
    return () => {
      const list = listRef.current;
      if (!list) return;
      const top = list.getBoundingClientRect().top;
      const first = leftAtEnd() ? undefined
        : [...list.querySelectorAll<HTMLElement>(`[id^="${prefix}"]`)].find((el) => el.getBoundingClientRect().bottom > top);
      if (first) places.set(scope, { id: first.id.slice(prefix.length), top: first.getBoundingClientRect().top - top });
      else places.delete(scope);
    };
  }, [scope, listRef, prefix]);
}
