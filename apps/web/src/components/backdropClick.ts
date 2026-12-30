import type { MouseEvent, PointerEvent } from "react";

/**
 * Cerrar una hoja al tocar el fondo (`.sheet-backdrop`), pero solo si el toque empezó en el fondo (issue #522).
 * Al seleccionar texto arrastrando dentro de la hoja y soltar afuera, el navegador manda el clic al fondo, y la hoja se
 * cerraba con lo que estabas escribiendo. Dónde empezó queda anotado en el mismo fondo, así no se pierde si la hoja se
 * vuelve a dibujar en el medio.
 * Va con `<div className="sheet-backdrop" {...backdropClick(close)}>`; con `useSheetExit` ya viene en `backdrop`.
 */
export function backdropClick(onClose: () => void) {
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      e.currentTarget.dataset.pressed = e.target === e.currentTarget ? "fondo" : "";
    },
    onClick: (e: MouseEvent<HTMLElement>) => {
      const fromBackdrop = e.currentTarget.dataset.pressed !== "";
      delete e.currentTarget.dataset.pressed;
      if (e.target === e.currentTarget && fromBackdrop) onClose();
    },
  };
}
