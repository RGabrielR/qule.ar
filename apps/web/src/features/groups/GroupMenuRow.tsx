import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { NavLink } from "react-router";
import type { MyGroup } from "../../api";
import { useHoldToOpen } from "../../components/useHoldToOpen";

export type GroupRowAction = "mute" | "leave";

/** Una fila de Mis grupos: tocarla abre el grupo; mantenerla apretada, Silenciar / Salir (como en Mensajes). */
export function GroupMenuRow({ group, className, style, positionMenu, onAction, children }: {
  group: MyGroup;
  className?: string;
  style?: CSSProperties;
  positionMenu: (menu: HTMLDivElement | null) => void;
  onAction: (action: GroupRowAction) => void;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const hold = useHoldToOpen(() => setOpen(true));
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
    <li className={`glist__row ${className ?? ""}`} style={style}>
      <NavLink ref={link} to={`/grupos/${group.id}`} className={`gcard${group.unread ? " gcard--unread" : ""}`}
        aria-expanded={open} aria-controls={open ? menuId : undefined} {...hold}>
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
