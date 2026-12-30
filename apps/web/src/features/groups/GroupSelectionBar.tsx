import { useEffect, useRef, useState } from "react";
import type { MyGroup } from "../../api";
import { BellIcon, BellOffIcon, CheckAllIcon, CloseIcon, DotsIcon, LeaveIcon } from "../../components/Icons";

/**
 * La barra de arriba de Mis grupos mientras hay grupos seleccionados, igual que en Mensajes (SelectionBar.tsx):
 * cuántos van y silenciar; con uno solo, también salir (del general no se puede). Escape o la cruz salen.
 */
export function GroupSelectionBar({ groups, total, onExit, onSelectAll, onMute, onLeave }: {
  groups: MyGroup[];
  total: number;
  onExit: () => void;
  onSelectAll: () => void;
  onMute: (muted: boolean) => void;
  onLeave: (group: MyGroup) => void;
}) {
  const [menu, setMenu] = useState(false);
  const dots = useRef<HTMLDivElement>(null);
  const allMuted = groups.length > 0 && groups.every((group) => group.muted);
  const single = groups.length === 1 && !groups[0].isGeneral ? groups[0] : null;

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
        <span className="select-count" key={groups.length}>{groups.length}</span> {groups.length === 1 ? "seleccionado" : "seleccionados"}
      </h1>
      <div className="topbar__actions">
        <button type="button" className="iconbtn" disabled={!groups.length} onClick={() => onMute(!allMuted)}
          aria-label={allMuted ? "Activar avisos" : "Silenciar"} title={allMuted ? "Activar avisos" : "Silenciar"}>
          {allMuted ? <BellIcon size={22} /> : <BellOffIcon size={22} />}
        </button>
        {(single || groups.length < total) && <div className="select-more" ref={dots}>
          <button type="button" className="iconbtn" aria-label="Más opciones" aria-haspopup="menu" aria-expanded={menu}
            onClick={() => setMenu((open) => !open)}><DotsIcon /></button>
          {menu && (
            <div className="menu menu--icons" role="menu">
              {groups.length < total && (
                <button type="button" role="menuitem" onClick={() => { setMenu(false); onSelectAll(); }}><CheckAllIcon />Seleccionar todos</button>
              )}
              {single && groups.length < total && <span className="menu__sep" role="separator" />}
              {single && (
                <button type="button" role="menuitem" className="danger" onClick={() => { setMenu(false); onLeave(single); }}><LeaveIcon />Salir del grupo</button>
              )}
            </div>
          )}
        </div>}
      </div>
    </header>
  );
}
