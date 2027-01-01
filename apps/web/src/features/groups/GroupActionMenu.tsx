import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { DotsIcon } from "../../components/Icons";

export function GroupActionMenu({ hasPendingRequests = false, label = "Opciones del grupo", className = "group-actions", children }: {
  hasPendingRequests?: boolean;
  label?: string;
  className?: string;
  children: (close: () => void) => ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const actionsId = useId();
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;

    function closeOutside(event: PointerEvent) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  /** El foco vuelve al botón: si la opción abre una ventana, al cerrarla se sigue desde ahí. */
  function close() {
    trigger.current?.focus({ preventScroll: true });
    setOpen(false);
  }

  return (
    <div
      className={className}
      ref={container}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        type="button"
        className="iconbtn iconbtn--badge"
        ref={trigger}
        aria-label={hasPendingRequests && !open ? `${label}, hay solicitudes pendientes` : label}
        aria-expanded={open}
        aria-controls={actionsId}
        onClick={() => setOpen(!open)}
      >
        <DotsIcon />
        {hasPendingRequests && !open && <span className="group-actions__dot" aria-hidden="true" />}
      </button>
      <div className="menu group-actions__menu" id={actionsId} hidden={!open}>
        {children(close)}
      </div>
    </div>
  );
}
