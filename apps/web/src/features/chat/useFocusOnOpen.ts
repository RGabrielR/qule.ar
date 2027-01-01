import { useEffect, useRef, type RefObject } from "react";
import { DESKTOP_QUERY } from "../desktop/useDesktop";

/**
 * En la compu, al abrir un chat el cursor ya está en el campo para escribir. Con pantalla táctil no: subiría el teclado
 * solo. Si la persona está escribiendo en otro lado o tiene algo abierto encima, no se lo saca.
 */
export function useFocusOnOpen(input: RefObject<HTMLTextAreaElement | null>) {
  const done = useRef(false);
  // Sin dependencias: en los grupos el campo aparece recién cuando llegan los datos
  useEffect(() => {
    if (done.current || !input.current) return;
    done.current = true;
    if (!window.matchMedia(`${DESKTOP_QUERY} and (pointer: fine)`).matches) return;
    if (document.activeElement?.closest('input, textarea, dialog, [role="dialog"], [role="menu"]')) return;
    input.current.focus({ preventScroll: true });
  });
}
