import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, type GroupInfo } from "../../api";
import { GroupAvatar } from "../../components/GroupAvatar";
import { Skeleton } from "../../components/Skeleton";
import { groupPath } from "./groupLink";

type ShareInfo = Pick<GroupInfo, "id" | "name" | "description" | "photo" | "photoExplicit" | "isGeneral">;

/**
 * Cada grupo se pide una sola vez por sesión, aunque su link aparezca en muchos mensajes o se vuelva a abrir el chat:
 * en el general se comparten muchos links y cada pedido son varias consultas a la base. Si falla, se reintenta la próxima vez.
 */
const shareInfo = new Map<string, Promise<ShareInfo>>();

function loadShareInfo(groupId: string) {
  let pending = shareInfo.get(groupId);
  if (!pending) {
    pending = api<GroupInfo>(`/groups/${groupId}`)
      .then(({ id, name, description, photo, photoExplicit, isGeneral }) => ({ id, name, description, photo, photoExplicit, isGeneral }));
    pending.catch(() => shareInfo.delete(groupId));
    shareInfo.set(groupId, pending);
  }
  return pending;
}

/**
 * El link de un grupo se muestra como una tarjeta con su foto, nombre y descripción. Toda la tarjeta es un link:
 * el grupo decide si muestra el chat o la pantalla para pedir ingreso. Los datos se piden al abrir el mensaje,
 * así también funcionan los links viejos y los que llegan en vivo.
 */
export function GroupShareCard({ groupId }: { groupId: string }) {
  const [group, setGroup] = useState<ShareInfo | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    setGroup(undefined);
    loadShareInfo(groupId)
      .then((data) => { if (alive) setGroup(data); })
      .catch(() => { if (alive) setGroup(null); });
    return () => { alive = false; };
  }, [groupId]);

  if (group === undefined) {
    return (
      <span className="group-share group-share--loading" aria-hidden="true">
        <span className="group-share__photo"><Skeleton className="group-share__skeleton-photo" /></span>
        <span className="group-share__text">
          <Skeleton className="group-share__skeleton-title" />
          <Skeleton className="group-share__skeleton-line" />
          <Skeleton className="group-share__skeleton-line" />
        </span>
      </span>
    );
  }

  if (group === null) {
    return (
      <Link className="group-share group-share--fallback" to={groupPath(groupId)}>
        <span className="group-share__text">
          <span className="group-share__title">Grupo de qule.ar</span>
          <span className="group-share__meta">No pudimos cargar la vista previa.</span>
        </span>
      </Link>
    );
  }

  return (
    <Link className="group-share" to={groupPath(group.id)}>
      <span className="group-share__photo">
        <GroupAvatar name={group.name} photo={group.photo} explicit={group.photoExplicit} general={group.isGeneral} />
      </span>
      <span className="group-share__text">
        <span className="group-share__title">{group.name}</span>
        {group.description && <span className="group-share__description">{group.description}</span>}
      </span>
    </Link>
  );
}
