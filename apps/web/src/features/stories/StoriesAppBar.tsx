import type { Ref } from "react";
import { CameraPlusIcon, PeopleIcon } from "../../components/Icons";

/** Barra de Historias: el título y las dos acciones (sacar una historia y ver personas), siempre fuera de la foto. */
export function StoriesAppBar({
  onCamera,
  onPeople,
  inert = false,
  headerRef,
}: {
  onCamera: () => void;
  onPeople: () => void;
  inert?: boolean;
  headerRef?: Ref<HTMLElement>;
}) {
  return (
    <header
      ref={headerRef}
      className="stories-appbar"
      inert={inert ? true : undefined}
      aria-hidden={inert ? true : undefined}
    >
      <h1 className="stories-appbar__title">Historias</h1>
      <div className="stories-appbar__actions">
        <button type="button" className="iconbtn" aria-label="Nueva historia" onClick={onCamera}>
          <CameraPlusIcon />
        </button>
        <button type="button" className="iconbtn" aria-label="Personas" onClick={onPeople}>
          <PeopleIcon />
        </button>
      </div>
    </header>
  );
}
