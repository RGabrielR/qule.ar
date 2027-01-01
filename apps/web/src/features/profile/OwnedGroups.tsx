import { Link } from "react-router";
import type { OwnedGroup } from "../../api";
import { GroupAvatar } from "../../components/GroupAvatar";
import { UserName } from "../../components/UserName";

/** Los grupos que tiene a cargo la persona del perfil, si eligió mostrarlos. Al tocar uno se abre su vista previa o el chat. */
export function OwnedGroups({ groups, mine }: { groups: OwnedGroup[]; mine: boolean }) {
  if (!groups.length) return null;
  return (
    <section className="profile__section" aria-labelledby="owned-groups">
      <h3 id="owned-groups">{mine ? "Tus grupos" : "Sus grupos"}</h3>
      <ul className="owned-groups">
        {groups.map((g) => (
          <li key={g.id}>
            <Link to={`/grupos/${g.id}`} className="owned-groups__item">
              <GroupAvatar name={g.name} photo={g.photo} explicit={g.photoExplicit} size="sm" />
              <div className="gcard__text">
                <div className="gcard__top"><b><UserName name={g.name} /></b></div>
                <p className="gcard__meta">{g.memberCount} {g.memberCount === 1 ? "miembro" : "miembros"}</p>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
