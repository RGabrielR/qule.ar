import { NavLink } from "react-router";

/** Mensajes: Chats y Toques. Las solapas cambian de vista; los chips de Chats solo filtran (discusión #517). */
export function MessagesTabs({ unseenToques }: { unseenToques: number }) {
  return (
    <nav className="tabs people-tabs" aria-label="Vistas de Mensajes">
      <NavLink to="/mensajes">Chats</NavLink>
      <NavLink to="/toques">
        Toques
        {unseenToques > 0 && <span className="badge badge--inline">{unseenToques > 99 ? "99+" : unseenToques}</span>}
      </NavLink>
    </nav>
  );
}
