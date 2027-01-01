import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { api, getSocket, type Toque } from "../../api";
import { ago } from "../../ago";
import { Avatar } from "../../components/Avatar";
import { ReactionIcon } from "../../components/Reactions";
import { SkeletonRows } from "../../components/Skeleton";
import { UserName } from "../../components/UserName";
import { useArrival } from "../../components/useArrival";
import { reactionLabel } from "../../reactions";
import { useExplicitBlur } from "../explicit/useExplicitBlur";

/** La lista de toques y cómo recargarla. Vive en Mensajes para que tirar para actualizar recargue la vista abierta. */
export type ToquesState = { list: Toque[] | null; failed: boolean; load: () => Promise<void> };

/**
 * Trae los toques solo mientras la solapa está abierta (active). Al verlos se marcan como vistos y, si llega uno con la
 * solapa abierta, aparece solo. Con la app en segundo plano espera a que vuelvas: si no, quedaría como visto uno que
 * nadie miró. Los que eran nuevos siguen marcados hasta que salís de la solapa.
 * Si falla una recarga y ya había lista, queda la que estaba; si falla la primera, se muestra el error con Reintentar.
 */
export function useToques(active: boolean): ToquesState {
  const [list, setList] = useState<Toque[] | null>(null);
  const [failed, setFailed] = useState(false);
  const fresh = useRef(new Map<string, string>()); // persona → fecha del toque nuevo
  const last = useRef(0);
  const load = useCallback(async () => {
    const turn = ++last.current;
    setFailed(false);
    try {
      const toques = await api<Toque[]>("/toques");
      if (turn !== last.current) return;
      for (const t of toques) if (t.unseen) fresh.current.set(t.id, t.at);
      setList(toques.map((t) => ({ ...t, unseen: fresh.current.get(t.id) === t.at })));
      // Siempre, aunque ninguno de la lista sea nuevo: el número puede contar uno que acá ya no se muestra
      api("/toques/seen", { method: "POST" }).then(() => window.dispatchEvent(new Event("mortero:toques"))).catch(() => {});
    } catch {
      if (turn === last.current) setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (!active) return;
    let waiting = false;
    const refresh = () => {
      waiting = document.hidden;
      if (!waiting) void load();
    };
    const onVisible = () => { if (waiting) refresh(); };
    refresh();
    const s = getSocket();
    s.on("toque", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      last.current++; // Lo que esté en camino ya no se muestra ni se marca como visto
      fresh.current.clear();
      s.off("toque", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, load]);
  return { list, failed, load };
}

/**
 * Los toques que te mandaron en los últimos 30 días (el último de cada persona), en Mensajes: son una forma de
 * arrancar una charla (discusión #517). Los nuevos quedan con un punto mientras la lista está abierta. Tocar la
 * fila abre el perfil, para devolver el toque o escribir.
 */
export function ToquesList({ list, failed, load }: ToquesState) {
  const blurOf = useExplicitBlur();
  const arrival = useArrival(list?.map((t) => t.id));

  if (!list && failed) {
    return (
      <div className="empty" role="alert">
        <p className="empty__title">No pudimos cargar los toques</p>
        <button type="button" className="btn btn--small" onClick={() => void load()}>Reintentar</button>
      </div>
    );
  }
  if (!list) return <SkeletonRows count={6} avatar={52} />;
  if (!list.length) {
    return (
      <div className="empty">
        <p className="empty__title">Todavía no hay toques</p>
        <p className="muted">Cuando alguien te mande uno, aparece acá.</p>
      </div>
    );
  }
  return (
    <>
      <p className="muted small page-note">Toques de los últimos 30 días. Tocá a alguien para ver su perfil, devolverle uno o escribirle.</p>
      <ul className="inbox">
        {list.map((t) => {
          const { className, style } = arrival(t.id);
          return (
          <li key={t.id} className={`inbox__row ${className ?? ""}`} style={style}>
            <Link to={`/perfil/${t.id}`} className="inbox__main" aria-label={`${t.name}: te mandó un toque, ${reactionLabel(t.kind)}${t.unseen ? ", nuevo" : ""}`}>
              <span className="inbox__avatar">
                <span className="inbox__photo">
                  <Avatar src={t.photo ?? null} name={t.name} size={52} appear blur={blurOf(t)} />
                  <span className="inbox__toque"><ReactionIcon kind={t.kind} size={16} /></span>
                </span>
              </span>
              <span className={`inbox__item ${t.unseen ? "inbox__item--unread" : ""}`}>
                <span className="inbox__text">
                  <span className="inbox__top">
                    <b className="chat-contact-name"><UserName name={t.name} /></b>
                    <time>{ago(t.at)}</time>
                  </span>
                  <span className="inbox__preview">Te mandó un toque: {reactionLabel(t.kind)}</span>
                </span>
                {t.unseen && <span className="inbox__new" />}
              </span>
            </Link>
          </li>
          );
        })}
      </ul>
    </>
  );
}
