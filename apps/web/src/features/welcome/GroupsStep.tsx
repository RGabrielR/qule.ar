import { useCallback, useEffect, useState, type RefObject } from "react";
import { Link } from "react-router";
import { api, type GroupListing } from "../../api";
import { GroupAvatar } from "../../components/GroupAvatar";
import { GroupIcon } from "../../components/Icons";
import { JoinButton } from "../../components/JoinButton";
import { SkeletonRows } from "../../components/Skeleton";

/** De los grupos más grandes con movimiento se muestran unos pocos al azar, así no reciben todos los pedidos los mismos. */
const POOL = 15;
const SHOWN = 3;
const LISTING = `/groups/all?activos=1&limit=${POOL}`;

function sample<T>(list: T[], size: number): T[] {
  const rest = [...list];
  const picked: T[] = [];
  while (rest.length && picked.length < size) picked.push(...rest.splice(Math.floor(Math.random() * rest.length), 1));
  return picked;
}

export function GroupsStep({ titleRef }: { titleRef: RefObject<HTMLHeadingElement | null> }) {
  const [groups, setGroups] = useState<GroupListing[] | null>(null);

  useEffect(() => {
    api<{ groups: GroupListing[] }>(LISTING)
      .then((r) => setGroups(sample(r.groups, SHOWN)))
      .catch(() => setGroups([]));
  }, []);

  // Después de pedir ingreso se actualiza el estado de los que ya están a la vista, sin cambiarlos por otros
  const refresh = useCallback(async () => {
    const { groups: fresh } = await api<{ groups: GroupListing[] }>(LISTING).catch(() => ({ groups: [] as GroupListing[] }));
    const byId = new Map(fresh.map((g) => [g.id, g]));
    setGroups((shown) => shown?.map((g) => byId.get(g.id) ?? g) ?? shown);
  }, []);

  return (
    <>
      <span className="welcome__icon"><GroupIcon /></span>
      <h1 className="auth__title" ref={titleRef} tabIndex={-1}>Sumate a la charla</h1>
      <p className="muted">
        {groups?.length === 0
          ? "Ya estás en el grupo general. En la pestaña Grupos podés buscar otros o crear el tuyo."
          : "Ya estás en el grupo general. Estos también tienen movimiento:"}
      </p>
      {groups == null ? <SkeletonRows count={SHOWN} square flush /> : groups.length > 0 && (
        <ul className="welcome__groups">
          {groups.map((g) => (
            <li key={g.id} className="welcome__group">
              <GroupAvatar name={g.name} photo={g.photo} explicit={g.photoExplicit} appear />
              <div className="gcard__text">
                <b>{g.name}</b>
                <p className="gcard__meta">{g.memberCount} {g.memberCount === 1 ? "miembro" : "miembros"}</p>
              </div>
              <JoinButton g={g} onChange={refresh} />
            </li>
          ))}
        </ul>
      )}
      <Link className="btn btn--primary" to="/cerca" replace>Ver quién está</Link>
      <Link className="btn btn--ghost" to="/yo/editar" replace>Completar mi perfil</Link>
    </>
  );
}
