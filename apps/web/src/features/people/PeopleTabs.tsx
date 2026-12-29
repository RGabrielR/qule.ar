import { NavLink } from "react-router";

/** Gente: Todos, Nuevos y Para ya. Los toques están en Mensajes (discusión #517). */
export function PeopleTabs() {
  return (
    <nav className="tabs people-tabs" aria-label="Vistas de Gente">
      <NavLink to="/cerca" end>Todos</NavLink>
      <NavLink to="/cerca/nuevos">Nuevos</NavLink>
      <NavLink to="/cerca/para-ya">Para ya</NavLink>
    </nav>
  );
}
