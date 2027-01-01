import { useState } from "react";
import topHat from "../../brand/galera-anio-nuevo.svg";
import mate from "../../brand/icono.svg";
import { useHideExplicit } from "../features/explicit/useExplicitBlur";
import { EyeOffIcon } from "./Icons";
import { photoAppear } from "./photoAppear";

/**
 * La imagen de un grupo: su foto si el dueño puso una, la inicial si no.
 * El chat general muestra el mate culo, el logo de la app.
 * `hat`: con la galera de Año Nuevo (solo "Nadie brinda solo", el 31 y el 1).
 * `appear`: la foto entra con un fundido cuando termina de cargar (listas).
 * `explicit`: la foto está marcada como explícita; se tapa si quien mira lo eligió (ver features/explicit). En las
 * listas, tocarla lleva al grupo; en grande (`big`), tocarla la muestra.
 */
export function GroupAvatar({ hat = false, ...props }: AvatarProps & { hat?: boolean }) {
  if (!hat) return <GroupImage {...props} />;
  return (
    <span className="gcard__hatted">
      <GroupImage {...props} />
      <img className="gcard__hat" src={topHat} alt="" width={480} height={380} />
    </span>
  );
}

type AvatarProps = {
  name: string;
  photo?: string | null;
  general?: boolean;
  size?: "sm" | "big";
  appear?: boolean;
  explicit?: boolean;
};

function GroupImage({ name, photo, general = false, size, appear = false, explicit = false }: AvatarProps) {
  const hideExplicit = useHideExplicit();
  const [revealed, setRevealed] = useState(false);
  const cls = `gcard__icon${size ? ` gcard__icon--${size}` : ""}`;
  if (general) {
    return (
      <span className={`${cls} gcard__icon--logo`} aria-hidden>
        <img src={mate} alt="" />
      </span>
    );
  }
  if (photo && explicit && hideExplicit && !revealed) {
    const covered = <><img src={photo} alt="" loading="lazy" /><EyeOffIcon /></>;
    return size === "big" ? (
      <button type="button" className={`${cls} gcard__icon--blur`} aria-label="Foto del grupo tapada. Ver foto" onClick={() => setRevealed(true)}>{covered}</button>
    ) : (
      <span className={`${cls} gcard__icon--blur`} role="img" aria-label="Foto tapada">{covered}</span>
    );
  }
  if (photo && appear) {
    return <img className={`${cls} gcard__icon--photo ${photoAppear.className}`} src={photo} alt="" loading="lazy" ref={photoAppear.ref} onLoad={photoAppear.onLoad} />;
  }
  if (photo) return <img className={`${cls} gcard__icon--photo`} src={photo} alt="" loading="lazy" />;
  return <span className={cls} aria-hidden>{name.trim().charAt(0).toUpperCase()}</span>;
}
