import { useCallback, type RefObject } from "react";

/** Con menos lugar que esto (las reacciones y un par de opciones) no se achica: se corre la lista para que se vea. */
const MIN_MENU_HEIGHT = 160;

/**
 * Ubica el menú de un mensaje o de un chat arriba o abajo de lo que lo abrió, según dónde entra.
 * `preferAbove`: se abre para arriba siempre que entre (lo estándar en los menús de contexto, así no lo tapa el
 * dedo); si no, para abajo. Sin eso se abre para abajo y solo sube si no entra. Si no entra de ningún lado, se desliza.
 */
export function useMessageMenuPosition(listRef: RefObject<HTMLDivElement | null>, setMenu?: (id: null) => void, preferAbove = false) {
  return useCallback((menu: HTMLDivElement | null) => {
    const list = listRef.current;
    if (!menu || !list) return;

    const viewport = window.visualViewport;
    const listBox = list.getBoundingClientRect();
    const viewportBottom = viewport ? viewport.offsetTop + viewport.height : window.innerHeight;
    const visibleBottom = Math.min(listBox.bottom, viewportBottom);
    // Lo de arriba que tapa: el encabezado fijo de la pantalla, si lo hay
    const header = list.querySelector(":scope > .topbar")?.getBoundingClientRect().bottom ?? 0;
    const visibleTop = Math.max(listBox.top, header, viewport?.offsetTop ?? 0);
    // Cuánto lugar tiene de cada lado, desde el borde que queda quieto. Con offsetHeight, que no cuenta la animación
    const roomIfAbove = (above: boolean) => {
      menu.classList.toggle("menu--above", above);
      const box = menu.getBoundingClientRect();
      return above ? box.bottom - visibleTop : visibleBottom - box.top;
    };
    const preferred = roomIfAbove(preferAbove);
    if (menu.offsetHeight > preferred) {
      const other = roomIfAbove(!preferAbove);
      if (menu.offsetHeight > other) {
        // No entra entero de ningún lado: va donde hay más lugar y se desliza por dentro
        const room = Math.max(preferred, other);
        roomIfAbove(preferred >= other ? preferAbove : !preferAbove);
        if (room < MIN_MENU_HEIGHT) {
          roomIfAbove(false);
          const box = menu.getBoundingClientRect();
          list.scrollTop += Math.min(box.top + menu.offsetHeight - visibleBottom, box.top - visibleTop);
        } else Object.assign(menu.style, { maxHeight: `${Math.floor(room) - 4}px`, overflowY: "auto", overscrollBehavior: "contain" });
      }
    }

    function closeOnOutsideClick(event: MouseEvent) {
      const target = event.target;
      if (!(target instanceof Element) || menu?.contains(target)) return;
      if (target.closest("[aria-controls]")?.getAttribute("aria-controls") === menu?.id) return;
      setMenu?.(null);
    }
    document.addEventListener("click", closeOnOutsideClick, true);
    return () => document.removeEventListener("click", closeOnOutsideClick, true);
  }, [listRef, setMenu, preferAbove]);
}
