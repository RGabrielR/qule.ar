import { useEffect } from "react";
import { useBackCloses } from "./useBackCloses";

/** La pregunta de la pantalla que tiene algo escrito sin guardar. */
let question: string | null = null;

/** Para los botones de la pantalla que salen sin ser un link (Volver, Cancelar). */
export function canLeave() {
  return question === null || confirm(question);
}

/**
 * Con cambios sin guardar, pregunta antes de salir: al tocar otra pestaña o cualquier link de la app, y al volver con
 * el botón o el gesto del celu.
 */
export function useUnsavedChanges(changed: boolean, ask: string) {
  useBackCloses(changed, () => (confirm(ask) ? "leave" : "stay"));

  useEffect(() => {
    if (!changed) return;
    question = ask;
    const onClick = (event: MouseEvent) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
      if (!link || (link.target && link.target !== "_self") || link.origin !== window.location.origin) return;
      if (confirm(ask)) return;
      // Antes de que le llegue al router
      event.preventDefault();
      event.stopPropagation();
    };
    document.addEventListener("click", onClick, true);
    return () => {
      question = null;
      document.removeEventListener("click", onClick, true);
    };
  }, [changed, ask]);
}
