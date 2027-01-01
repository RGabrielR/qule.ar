import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { useLocation } from "react-router";
import { useReturning } from "./pageTransition";

/**
 * Lo que se estaba viendo en cada pantalla (por dirección: ruta + búsqueda), para volver al mismo lugar
 * al tocar Volver o al cambiar de pestaña y regresar. Vive en memoria: al recargar la app se empieza de cero.
 */
const scrolls = new Map<string, number>();
const counts = new Map<string, number>();
const queries = new Map<string, string>();

/** Cuántos elementos había cargados en una lista paginada (por ejemplo, "Ver más grupos"). */
export const loadedCount = {
  get: (key: string) => counts.get(key) ?? 0,
  set: (key: string, n: number) => void counts.set(key, n),
};

/** Lo que se estaba buscando en una lista (por ejemplo, los integrantes de un grupo). */
export const savedQuery = {
  get: (key: string) => queries.get(key) ?? "",
  set: (key: string, query: string) => void queries.set(key, query),
};

/**
 * Guarda el scroll de `ref` mientras se mueve y lo devuelve cuando la pantalla tiene su contenido (`ready`).
 * Se devuelve una sola vez por dirección: después manda lo que haga la persona.
 */
export function useRememberScroll(ref: RefObject<HTMLElement | null>, ready: boolean) {
  const { pathname, search } = useLocation();
  const key = pathname + search;
  const restored = useRef<string | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const save = () => scrolls.set(key, el.scrollTop);
    el.addEventListener("scroll", save, { passive: true });
    return () => el.removeEventListener("scroll", save);
  }, [key, ref]);

  useLayoutEffect(() => {
    if (!ready || restored.current === key) return;
    restored.current = key;
    const top = scrolls.get(key);
    if (ref.current && top) ref.current.scrollTop = top;
  }, [ready, key, ref]);
}

/** Cuánto se espera a que la lista crezca hasta donde estaba, y cada cuánto se mira. */
const GROW_MS = 3000;
const GROW_STEP_MS = 60;

/**
 * Como useRememberScroll, para las pantallas que se abren desde otra (los detalles de un grupo, un perfil, el panel):
 * vuelven a su lugar solo al volver a ellas; al abrirlas de nuevo empiezan de arriba. Lo que se ve puede llegar de a
 * partes, así que se espera un momento a que la lista vuelva a tener su alto. Si la persona la toca, manda ella.
 * `mounted`: pasalo si el elemento de `ref` recién aparece cuando carga la pantalla.
 */
export function useReturnScroll(ref: RefObject<HTMLElement | null>, mounted = true) {
  const { pathname, search } = useLocation();
  const key = pathname + search;
  const returning = useReturning();

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const top = returning ? scrolls.get(key) ?? 0 : 0;
    let timer = 0;
    const started = Date.now();
    const stop = () => {
      window.clearInterval(timer);
      timer = 0;
    };
    const save = () => { if (!timer) scrolls.set(key, el.scrollTop); };
    const restore = () => {
      el.scrollTop = top;
      if (el.scrollTop >= top - 1 || Date.now() - started > GROW_MS) stop();
    };
    if (top) {
      timer = window.setInterval(restore, GROW_STEP_MS);
      restore();
    } else scrolls.delete(key);
    el.addEventListener("scroll", save, { passive: true });
    for (const event of ["pointerdown", "wheel", "keydown"]) el.addEventListener(event, stop, { passive: true });
    return () => {
      stop();
      el.removeEventListener("scroll", save);
      for (const event of ["pointerdown", "wheel", "keydown"]) el.removeEventListener(event, stop);
    };
  }, [key, ref, returning, mounted]);
}
