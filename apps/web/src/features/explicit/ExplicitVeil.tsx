import { EyeOffIcon, FlagIcon } from "../../components/Icons";
import { GroupActionMenu } from "../groups/GroupActionMenu";

/**
 * Fotos explícitas tapadas (discusión #255). Un modelo que corre en nuestro servidor marca las fotos con genitales
 * o culo al descubierto; quien eligió taparlas (Configuración → Fotos) las ve borrosas en la grilla, en los
 * perfiles y en los grupos. La marca no ordena, no filtra y no sanciona: solo tapa.
 */

/** Sobre la foto tapada (de un perfil o de un grupo): qué es y el botón para verla igual. */
export function ExplicitVeil({ onReveal, label = "Foto explícita" }: { onReveal: () => void; label?: string }) {
  return (
    <div className="explicit-veil">
      <EyeOffIcon />
      <p>{label}</p>
      <button type="button" className="btn btn--small explicit-veil__btn" onClick={onReveal}>Ver foto</button>
    </div>
  );
}

/**
 * Sobre una foto de perfil ajeno sin tapar, para quien tiene tapadas las fotos explícitas: avisar que esta lo es.
 * Va en un menú, para no competir con la foto, y abre una confirmación (ExplicitFlagDialog).
 * El aviso va a moderación (Fotos tapadas → Avisos) y sirve para calibrar el modelo.
 */
export function ExplicitFlagMenu({ onFlag }: { onFlag: () => void }) {
  return (
    <GroupActionMenu label="Opciones de la foto" className="profile__flag">
      {(close) => (
        <button type="button" aria-haspopup="dialog" onClick={() => { close(); onFlag(); }}>
          <FlagIcon /> Avisar que es explícita
        </button>
      )}
    </GroupActionMenu>
  );
}

/** Sobre la foto tapada de la grilla: solo el ícono (tocar la foto abre el perfil). */
export function ExplicitTileMark() {
  return <span className="tile__veil" aria-hidden="true"><EyeOffIcon /></span>;
}
