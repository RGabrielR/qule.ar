import { useEffect, useState } from "react";
import { Link } from "react-router";
import { api, type GroupInfo } from "../../api";
import { GroupAvatar } from "../../components/GroupAvatar";
import { Skeleton } from "../../components/Skeleton";
import { groupPath } from "./groupLink";

/**
 * El link de un grupo se muestra como una tarjeta con su foto, nombre y descripción, y un botón para entrar.
 * Los datos se piden al abrir el mensaje: así también funcionan los links viejos y los que llegan en vivo.
 */
export function GroupShareCard({ groupId }: { groupId: string }) {
  const [group, setGroup] = useState<GroupInfo | null | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    setGroup(undefined);
    api<GroupInfo>(`/groups/${groupId}`)
      .then((data) => { if (alive) setGroup(data); })
      .catch(() => { if (alive) setGroup(null); });
    return () => { alive = false; };
  }, [groupId]);

  if (group === undefined) {
    return (
      <span className="group-share group-share--loading" aria-hidden="true">
        <span className="group-share__main">
          <Skeleton className="group-share__skeleton-photo" />
          <span className="group-share__text">
            <Skeleton className="group-share__skeleton-title" />
            <Skeleton className="group-share__skeleton-line" />
          </span>
        </span>
        <Skeleton className="group-share__skeleton-button" />
      </span>
    );
  }

  if (group === null) {
    return (
      <span className="group-share">
        <span className="group-share__text">
          <span className="group-share__kicker">Grupo</span>
          <span className="group-share__title">Grupo de qule.ar</span>
          <span className="group-share__meta">No pudimos cargar la vista previa.</span>
        </span>
        <Link className="btn btn--small group-share__join" to={groupPath(groupId)}>Abrir grupo</Link>
      </span>
    );
  }

  const href = groupPath(group.id);
  const members = `${group.memberCount} ${group.memberCount === 1 ? "miembro" : "miembros"}`;
  const action = group.role ? "Abrir grupo" : group.pending ? "Solicitud enviada" : "Unirse";
  return (
    <span className="group-share">
      <Link className="group-share__main" to={href}>
        <GroupAvatar name={group.name} photo={group.photo} general={group.isGeneral} size="big" />
        <span className="group-share__text">
          <span className="group-share__kicker">Grupo</span>
          <span className="group-share__title">{group.name}</span>
          {group.description && <span className="group-share__description">{group.description}</span>}
          <span className="group-share__meta">{members}</span>
        </span>
      </Link>
      <Link
        className={`btn btn--small group-share__join${group.role || group.pending ? "" : " btn--primary"}`}
        to={href}
        aria-label={`${action}: ${group.name}`}
      >
        {action}
      </Link>
    </span>
  );
}
