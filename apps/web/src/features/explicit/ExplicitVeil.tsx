import { useState } from "react";
import { EyeOffIcon } from "../../components/Icons";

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
 * Sobre una foto de perfil ajeno sin tapar, para quien tiene tapadas las fotos explícitas: "esta debería estar
 * tapada". Va a moderación (Fotos tapadas → Avisos) y sirve para calibrar el modelo.
 */
export function ExplicitFlagButton({ onFlag }: { onFlag: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button" className="iconbtn iconbtn--float profile__flag" disabled={busy}
      aria-label="Avisar que esta foto debería estar tapada" title="Debería estar tapada"
      onClick={async () => { setBusy(true); try { await onFlag(); } finally { setBusy(false); } }}
    >
      <EyeOffIcon />
    </button>
  );
}

/** Sobre la foto tapada de la grilla: solo el ícono (tocar la foto abre el perfil). */
export function ExplicitTileMark() {
  return <span className="tile__veil" aria-hidden="true"><EyeOffIcon /></span>;
}
