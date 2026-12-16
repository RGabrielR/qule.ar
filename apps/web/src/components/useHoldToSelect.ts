import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { motionMs } from "../motion";

const MOVE_TOLERANCE = 10;

/**
 * Las filas de Mensajes y de Mis grupos: mantener apretada una la selecciona (y desde ahí, tocar suma o saca otras),
 * como en las apps de mensajería. Con mouse o teclado, el clic derecho y Shift+F10 abren su menú.
 * Devuelve los handlers para el elemento de la fila; el toque que terminó seleccionando no abre nada.
 */
export function useHoldToSelect({ selecting, onSelect, onMenu }: {
  /** Ya hay filas seleccionadas: tocar suma o saca en vez de abrir. */
  selecting: boolean;
  onSelect: () => void;
  onMenu: () => void;
}) {
  const press = useRef<{ pointerId: number; x: number; y: number; timer: number } | null>(null);
  const swallowClick = useRef(false);
  const lastPointer = useRef("mouse");
  const latest = useRef({ onSelect, onMenu });
  latest.current = { onSelect, onMenu };

  function cancel(pointerId?: number) {
    if (!press.current || (pointerId !== undefined && press.current.pointerId !== pointerId)) return;
    window.clearTimeout(press.current.timer);
    press.current = null;
  }

  useEffect(() => () => cancel(), []);

  return {
    "aria-haspopup": "menu" as const,
    "aria-keyshortcuts": "Shift+F10 ContextMenu",
    onPointerDown(event: PointerEvent) {
      if (!event.isPrimary || event.button !== 0) return;
      lastPointer.current = event.pointerType;
      cancel();
      swallowClick.current = false;
      if (selecting) return;
      const { pointerId, clientX, clientY } = event;
      const timer = window.setTimeout(() => {
        press.current = null;
        swallowClick.current = true;
        navigator.vibrate?.(10);
        latest.current.onSelect();
      }, motionMs("--dur-hold"));
      press.current = { pointerId, x: clientX, y: clientY, timer };
    },
    // Moverse es desplazar la lista (o cambiar de pestaña): ya no es mantener apretado
    onPointerMove(event: PointerEvent) {
      const active = press.current;
      if (active?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - active.x, event.clientY - active.y) > MOVE_TOLERANCE) cancel(event.pointerId);
    },
    onPointerUp: (event: PointerEvent) => cancel(event.pointerId),
    onPointerCancel: (event: PointerEvent) => cancel(event.pointerId),
    onDragStart: (event: { preventDefault: () => void }) => event.preventDefault(),
    onContextMenu(event: MouseEvent) {
      event.preventDefault();
      // En el celu, mantener apretado ya selecciona: el menú es para el clic derecho
      if (lastPointer.current === "mouse" && !selecting) latest.current.onMenu();
    },
    onKeyDown(event: KeyboardEvent) {
      if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
        event.preventDefault();
        latest.current.onMenu();
      }
    },
    onClickCapture(event: MouseEvent) {
      if (swallowClick.current && event.detail !== 0) {
        swallowClick.current = false;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (selecting) {
        event.preventDefault();
        event.stopPropagation();
        latest.current.onSelect();
      }
    },
  };
}
