import type { ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { Logo } from "../../components/Logo";
import { opensWithSavedMe } from "./savedMe";

type Props = { waiting: boolean; unreachable: boolean; onRetry: () => void; children: ReactNode };

/**
 * Con la cuenta provisoria (ver savedMe.ts) solo se dibujan las listas: las demás pantallas esperan a la de verdad.
 * Si el servidor no contesta, lo dice y deja volver a una lista.
 */
export function WaitForMe({ waiting, unreachable, onRetry, children }: Props) {
  const { pathname } = useLocation();
  if (!waiting || opensWithSavedMe(pathname)) return children;
  if (!unreachable) return <div className="splash"><Logo className="splash__logo" /></div>;
  return (
    <div className="page">
      <div className="empty" role="alert">
        <p className="empty__title">No pudimos conectarnos</p>
        <p className="muted">Revisá tu conexión y probá de nuevo.</p>
        <button className="btn btn--small" onClick={onRetry}>Reintentar</button>
        <Link className="linkbtn" to="/cerca">Volver a Gente</Link>
      </div>
    </div>
  );
}
