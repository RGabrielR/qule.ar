import { useEffect, useRef, useState } from "react";
import type { ConversationSummary } from "../../api";
import { BellIcon, BellOffIcon, BlockIcon, CheckAllIcon, CloseIcon, DotsIcon, FlagIcon, TrashIcon } from "../../components/Icons";
import type { ConversationAction } from "./ConversationActions";

/**
 * La barra de arriba de Mensajes mientras hay chats seleccionados (como en las apps de mensajería):
 * cuántos van, silenciar y vaciar; con uno solo, también bloquear y reportar (de a uno: son de moderación).
 * Escape o la cruz salen.
 */
export function SelectionBar({ chats, total, onExit, onSelectAll, onMany, onOne }: {
  chats: ConversationSummary[];
  total: number;
  onExit: () => void;
  onSelectAll: () => void;
  onMany: (action: "mute" | "remove") => void;
  onOne: (action: ConversationAction) => void;
}) {
  const [menu, setMenu] = useState(false);
  const dots = useRef<HTMLDivElement>(null);
  const allMuted = chats.length > 0 && chats.every((chat) => chat.muted);
  const single = chats.length === 1 && chats[0].other ? chats[0] : null;

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") onExit();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onExit]);

  useEffect(() => {
    if (!menu) return;
    function outside(event: PointerEvent) {
      if (event.target instanceof Node && !dots.current?.contains(event.target)) setMenu(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [menu]);

  return (
    <header className="topbar topbar--select">
      <button type="button" className="iconbtn" aria-label="Salir de la selección" onClick={onExit}><CloseIcon /></button>
      <h1 className="topbar__title topbar__title--sm topbar__grow" aria-live="polite">
        <span className="select-count" key={chats.length}>{chats.length}</span> {chats.length === 1 ? "seleccionado" : "seleccionados"}
      </h1>
      <div className="topbar__actions">
        <button type="button" className="iconbtn" disabled={!chats.length} onClick={() => onMany("mute")}
          aria-label={allMuted ? "Activar avisos" : "Silenciar"} title={allMuted ? "Activar avisos" : "Silenciar"}>
          {allMuted ? <BellIcon size={22} /> : <BellOffIcon size={22} />}
        </button>
        <button type="button" className="iconbtn iconbtn--danger" disabled={!chats.length} onClick={() => onMany("remove")}
          aria-label="Vaciar" title="Vaciar"><TrashIcon /></button>
        {(single || chats.length < total) && <div className="select-more" ref={dots}>
          <button type="button" className="iconbtn" aria-label="Más opciones" aria-haspopup="menu" aria-expanded={menu}
            onClick={() => setMenu((open) => !open)}><DotsIcon /></button>
          {menu && (
            <div className="menu menu--icons" role="menu">
              {chats.length < total && (
                <button type="button" role="menuitem" onClick={() => { setMenu(false); onSelectAll(); }}><CheckAllIcon />Seleccionar todos</button>
              )}
              {single && chats.length < total && <span className="menu__sep" role="separator" />}
              {single && (
                <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(false); onOne("block"); }}><BlockIcon />Bloquear</button>
              )}
              {single && (
                <button type="button" role="menuitem" className="menu__report" onClick={() => { setMenu(false); onOne("report"); }}><FlagIcon />Reportar</button>
              )}
            </div>
          )}
        </div>}
      </div>
    </header>
  );
}
