import { useEffect, useRef } from "react";
import { ApiError, getSocket } from "../api";

/**
 * No se pudo cargar (sin señal, servidor caído o demasiados pedidos): conviene reintentar.
 * Las demás respuestas (no existe, no tenés acceso) son definitivas.
 */
export function isLoadFailure(error: unknown) {
  return !(error instanceof ApiError) || error.status >= 500 || error.status === 429;
}

/** Mientras `failed`, vuelve a cargar sola una vez que regresa la conexión. */
export function useRetryOnReconnect(failed: boolean, retry: () => void) {
  const latest = useRef(retry);
  latest.current = retry;
  useEffect(() => {
    if (!failed) return;
    const run = () => latest.current();
    const s = getSocket();
    window.addEventListener("online", run);
    s.on("connect", run);
    return () => {
      window.removeEventListener("online", run);
      s.off("connect", run);
    };
  }, [failed]);
}

export function LoadError({ title, onRetry }: { title: string; onRetry: () => void }) {
  return (
    <div className="empty" role="alert">
      <p className="empty__title">{title}</p>
      <p className="muted">Revisá tu conexión y probá de nuevo.</p>
      <button type="button" className="btn btn--small" onClick={onRetry}>Reintentar</button>
    </div>
  );
}
