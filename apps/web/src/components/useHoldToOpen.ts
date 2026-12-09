import { useEffect, useRef, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";

const HOLD_MS = 500;
const MOVE_TOLERANCE = 10;

/**
 * Mantener apretado (o Shift+F10 / tecla de menú) abre un menú, como en la lista de Mensajes.
 * Devuelve los handlers para el enlace de la fila: si se abrió el menú, el toque no navega.
 */
export function useHoldToOpen(onOpen: () => void) {
  const press = useRef<{ pointerId: number; x: number; y: number; timer: number } | null>(null);
  const swallowClick = useRef(false);
  const open = useRef(onOpen);
  open.current = onOpen;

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
      cancel();
      swallowClick.current = false;
      const { pointerId, clientX, clientY } = event;
      const timer = window.setTimeout(() => {
        press.current = null;
        swallowClick.current = true;
        open.current();
      }, HOLD_MS);
      press.current = { pointerId, x: clientX, y: clientY, timer };
    },
    onPointerMove(event: PointerEvent) {
      const active = press.current;
      if (active?.pointerId === event.pointerId &&
        Math.hypot(event.clientX - active.x, event.clientY - active.y) > MOVE_TOLERANCE) cancel(event.pointerId);
    },
    onPointerUp: (event: PointerEvent) => cancel(event.pointerId),
    onPointerLeave: (event: PointerEvent) => cancel(event.pointerId),
    onPointerCancel: (event: PointerEvent) => cancel(event.pointerId),
    onDragStart: (event: { preventDefault: () => void }) => event.preventDefault(),
    onContextMenu: (event: MouseEvent) => event.preventDefault(),
    onKeyDown(event: KeyboardEvent) {
      if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
        event.preventDefault();
        open.current();
      }
    },
    onClick(event: MouseEvent) {
      if (!swallowClick.current || event.detail === 0) return;
      swallowClick.current = false;
      event.preventDefault();
    },
  };
}
