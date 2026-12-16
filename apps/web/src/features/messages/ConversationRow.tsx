import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { NavLink } from "react-router";
import type { ConversationSummary } from "../../api";
import { CheckIcon } from "../../components/Icons";
import { useHoldToSelect } from "../../components/useHoldToSelect";
import type { ConversationAction } from "./ConversationActions";
import { ConversationMenu } from "./ConversationMenu";

/**
 * Una fila de Mensajes: tocarla abre el chat; mantenerla apretada la selecciona (y desde ahí se suman más), igual
 * que en Mis grupos. Con mouse o teclado, clic derecho o Shift+F10 abren el menú de siempre.
 */
export function ConversationRow({
  chat, avatar, children, className, style, selecting, selected, onSelect, positionMenu, onAction,
}: {
  chat: ConversationSummary;
  /** Para la entrada escalonada de la fila (useArrival) */
  className?: string;
  style?: CSSProperties;
  /** La foto va afuera del enlace al chat: abre el perfil. */
  avatar?: ReactNode;
  children: ReactNode;
  /** Hay chats seleccionados: tocar suma o saca en vez de abrir. */
  selecting: boolean;
  selected: boolean;
  onSelect: () => void;
  positionMenu: (menu: HTMLDivElement | null) => void;
  onAction: (action: ConversationAction) => void;
}) {
  const [menu, setMenu] = useState(false);
  const link = useRef<HTMLAnchorElement>(null);
  const menuId = `chat-menu-${chat.id}`;
  const { "aria-haspopup": hasPopup, "aria-keyshortcuts": shortcuts, ...hold } =
    useHoldToSelect({ selecting, onSelect, onMenu: () => setMenu(true) });

  return (
    <li className={`inbox__row ${selected ? "inbox__row--selected" : ""} ${className ?? ""}`} style={style}>
      <div className="inbox__main" {...hold}>
        {avatar}
        {selecting && (
          <span className={`inbox__check ${selected ? "inbox__check--on" : ""}`} aria-hidden>{selected && <CheckIcon />}</span>
        )}
        {/* NavLink: en compu la charla abierta queda marcada en la lista (ver features/desktop/SplitView.tsx) */}
        <NavLink
          ref={link}
          to={`/mensajes/${chat.id}`}
          className={`inbox__item ${chat.unread ? "inbox__item--unread" : ""}`}
          aria-haspopup={hasPopup}
          aria-expanded={menu}
          aria-controls={menu ? menuId : undefined}
          aria-keyshortcuts={shortcuts}
        >
          {children}
        </NavLink>
      </div>
      {menu && <ConversationMenu id={menuId} className="menu--inbox" anchor={link}
        muted={chat.muted} canModerate={Boolean(chat.other)} positionMenu={positionMenu}
        onAction={onAction} onClose={() => setMenu(false)} />}
    </li>
  );
}
