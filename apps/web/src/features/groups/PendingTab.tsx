import { NavLink } from "react-router";
import type { MyGroup, MyInvite } from "../../api";
import { GroupAvatar } from "../../components/GroupAvatar";
import { MyInvites } from "../../components/Invite";

/** Cuántas cosas esperan una respuesta mía: invitaciones que me llegaron y solicitudes en los grupos que modero. */
export function pendingTotal(groups: MyGroup[] | null, invites: MyInvite[] | null) {
  return (groups?.reduce((n, g) => n + g.pendingCount, 0) ?? 0) + (invites?.length ?? 0);
}

/**
 * Solapa Solicitudes de Mis grupos: lo que antes aparecía arriba de la lista y tapaba los grupos.
 * Las invitaciones se contestan acá; las solicitudes de cada grupo, en su pantalla de solicitudes.
 */
export function PendingTab({ groups, invites, onChange }: { groups: MyGroup[]; invites: MyInvite[]; onChange: () => void }) {
  const withRequests = groups.filter((g) => g.pendingCount > 0);
  if (!invites.length && !withRequests.length) {
    return (
      <div className="empty">
        <p className="empty__title">No hay nada pendiente</p>
        <p className="muted">Acá vas a ver las invitaciones que te lleguen y quién pide entrar a los grupos que moderás.</p>
      </div>
    );
  }
  return (
    <>
      <MyInvites invites={invites} onChange={onChange} />
      {withRequests.length > 0 && (
        <section className="section">
          <h2 className="section__title">Piden entrar a tus grupos</h2>
          <ul className="glist">
            {withRequests.map((g) => (
              <li key={g.id}>
                <NavLink to={`/grupos/${g.id}/solicitudes`} className="gcard">
                  <GroupAvatar name={g.name} photo={g.photo} explicit={g.photoExplicit} general={g.isGeneral} />
                  <div className="gcard__text">
                    <div className="gcard__top"><b>{g.name}</b></div>
                    <p className="gcard__meta">{g.pendingCount === 1 ? "1 solicitud" : `${g.pendingCount} solicitudes`}</p>
                  </div>
                  <span className="badge badge--inline">{g.pendingCount}</span>
                </NavLink>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
