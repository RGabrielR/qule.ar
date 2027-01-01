import { useEffect, useRef } from "react";
import { useBackCloses } from "../features/navigation/useBackCloses";

/**
 * Va como primer hijo de una hoja (role="dialog"). Al abrirse le pasa el foco (así el lector de pantalla la anuncia
 * y el teclado queda adentro), Escape y Volver (del celu o del navegador) la cierran, y al cerrarse devuelve el foco a
 * donde estaba. `ownBack`: la hoja ya maneja Volver por su cuenta (los filtros de Gente tienen su propio paso).
 */
export function DialogFocus({ onClose, ownBack = false }: { onClose: () => void; ownBack?: boolean }) {
  const marker = useRef<HTMLSpanElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useBackCloses(!ownBack, () => {
    // Ya se está yendo (ver useSheetExit): volver es para salir de la pantalla
    if (marker.current?.closest("[data-closing]")) return "leave";
    close.current();
  });

  useEffect(() => {
    const dialog = marker.current?.closest<HTMLElement>('[role="dialog"]');
    if (!dialog) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!dialog.contains(document.activeElement)) {
      if (!dialog.hasAttribute("tabindex")) dialog.tabIndex = -1;
      dialog.focus({ preventScroll: true });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      close.current();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);

  return <span ref={marker} hidden />;
}
