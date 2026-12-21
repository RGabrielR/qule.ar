import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { NavLink } from "react-router";
import type { MyGroup } from "../../api";
import { CheckIcon } from "../../components/Icons";
import { useHoldToSelect } from "../../components/useHoldToSelect";

export type GroupRowAction = "mute" | "leave";

/**
 * Una fila de Mis grupos, igual que en Mensajes: tocarla abre el grupo; mantenerla apretada la selecciona (y desde ahí
 * se suman más). Con mouse o teclado, clic derecho o Shift+F10 abren Silenciar / Salir.
 */
export function GroupRow({ group, className, style, selecting, selected, onSelect, positionMenu, onAction, children }: {
  group: MyGroup;
  className?: string;
  style?: CSSProperties;
  /** Hay grupos seleccionados: tocar suma o saca en vez de abrir. */
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  positionMenu: (menu: HTMLDivElement | null) => void;
  onAction: (action: GroupRowAction) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const hold = useHoldToSelect({ selecting, onSelect, onMenu: () => setOpen(true) });
  const menuId = `group-menu-${group.id}`;

  useEffect(() => {
    if (!open) return;
    menu.current?.querySelector("button")?.focus({ preventScroll: true });
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !link.current?.contains(event.target) && !menu.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [open]);

  function closeAndFocus() {
    link.current?.focus({ preventScroll: true });
    setOpen(false);
  }

  function act(action: GroupRowAction) {
    closeAndFocus();
    onAction(action);
  }

  function onMenuKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      closeAndFocus();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]'));
      const index = items.findIndex((item) => item === document.activeElement);
      items[(index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
    }
  }

  return (
    <li className={`glist__row ${selected ? "glist__row--selected" : ""} ${className ?? ""}`} style={style}>
      <NavLink ref={link} to={`/grupos/${group.id}`} className={`gcard${group.unread ? " gcard--unread" : ""}`}
        aria-expanded={open} aria-controls={open ? menuId : undefined} {...hold}>
        {selecting && (
          <span className={`inbox__check glist__check ${selected ? "inbox__check--on" : ""}`} aria-hidden>{selected && <CheckIcon />}</span>
        )}
        {children}
      </NavLink>
      {open && (
        <div id={menuId} className="menu menu--inbox" role="menu" aria-label={`Opciones de ${group.name}`}
          ref={(element) => { menu.current = element; positionMenu(element); }}
          onKeyDown={onMenuKey} onBlur={(event) => {
            if (event.relatedTarget instanceof Node &&
              !link.current?.contains(event.relatedTarget) && !menu.current?.contains(event.relatedTarget)) setOpen(false);
          }}>
          <button type="button" role="menuitem" onClick={() => act("mute")}>{group.muted ? "Activar avisos" : "Silenciar"}</button>
          {/* Del general no se puede salir: es el chat de toda la app */}
          {!group.isGeneral && <button type="button" role="menuitem" className="danger" onClick={() => act("leave")}>Salir del grupo</button>}
        </div>
      )}
    </li>
  );
}
