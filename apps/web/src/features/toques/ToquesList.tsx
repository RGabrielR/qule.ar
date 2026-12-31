import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router";
import { api, type Toque } from "../../api";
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
 * Trae los toques solo mientras la solapa está abierta (active). Al traerlos se marcan como vistos. Si falla una
 * recarga y ya había lista, queda la que estaba; si falla la primera, se muestra el error con Reintentar.
 */
export function useToques(active: boolean): ToquesState {
  const [list, setList] = useState<Toque[] | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(async () => {
    setFailed(false);
    try {
      const t = await api<Toque[]>("/toques");
      setList(t);
      if (t.some((x) => x.unseen)) {
        api("/toques/seen", { method: "POST" }).then(() => window.dispatchEvent(new Event("mortero:toques"))).catch(() => {});
      }
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    if (active) void load();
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
