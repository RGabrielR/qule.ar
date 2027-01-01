import { useCallback, useEffect, useState, type ComponentType } from "react";
import { useRetryOnReconnect } from "./LoadError";
import { latestVersion, THIS_VERSION, updateTo } from "../appVersion";

/**
 * Una pantalla que baja aparte, recién cuando hace falta, para que la primera carga sea más liviana.
 * Si ya se bajó (ver `preload`), se dibuja en el acto, sin pasar por una pantalla vacía.
 *
 * Cuando sale una versión nueva, los archivos de la anterior dejan de existir: si no se puede bajar la pantalla y hay
 * otra versión, se recarga la app en esa misma dirección. Si es por la conexión, ofrece reintentar.
 */
export function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>) {
  let page: ComponentType<P> | null = null;
  const fetchPage = async () => (page ??= await load());

  function LazyPage(props: P) {
    const [Page, setPage] = useState<ComponentType<P> | null>(() => page);
    const [failed, setFailed] = useState(false);

    const open = useCallback(async () => {
      setFailed(false);
      try {
        const loaded = await fetchPage();
        setPage(() => loaded);
      } catch {
        const latest = await latestVersion();
        const updating = latest && latest !== THIS_VERSION && await updateTo(latest);
        if (!updating) setFailed(true);
      }
    }, []);
    // Se mira lo que tiene esta pantalla, no `page`: puede terminar de bajar justo entre el primer dibujo y este efecto
    useEffect(() => { if (!Page) void open(); }, [Page, open]);
    useRetryOnReconnect(failed, () => void open());

    if (Page) return <Page {...props} />;
    return (
      <div className="page" aria-busy={!failed}>
        {failed && (
          <div className="empty" role="alert">
            <p className="empty__title">No se pudo abrir esta pantalla</p>
            <p className="muted">Revisá tu conexión y probá de nuevo.</p>
            <button className="btn btn--small" onClick={() => void open()}>Reintentar</button>
          </div>
        )}
      </div>
    );
  }
  LazyPage.preload = () => void fetchPage().catch(() => {});
  return LazyPage;
}
