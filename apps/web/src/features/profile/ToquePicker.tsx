import { useLayoutEffect, useRef, useState } from "react";
import { ReactionPicker } from "../../components/Reactions";
import { motionMs } from "../../motion";

/**
 * El panel para elegir el toque, en el perfil. Aparece desde el botón del toque (un leve agrandado con fundido) y los
 * íconos salen de a uno. Al cerrarse (con el botón o al mandar un toque) se achica y se desvanece en vez de
 * desaparecer de golpe.
 */
export function ToquePicker({ open, onPick }: { open: boolean; onPick: (kind: string) => void }) {
  const [shown, setShown] = useState(open);
  const panel = useRef<HTMLDivElement>(null);
  if (open && !shown) setShown(true);

  // Solo opacidad y escala (no el alto): así el celu lo mueve sin recalcular el perfil en cada cuadro y se ve fluido
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const easing = getComputedStyle(document.documentElement).getPropertyValue("--ease-sheet").trim() || "ease-out";
    const folded = { opacity: 0, transform: "translateY(-6px) scale(0.92)" };
    const unfolded = { opacity: 1, transform: "none" };
    if (open) {
      el.classList.add("toque-picker--in");
      if (reduced) return;
      const growing = el.animate([folded, unfolded], { duration: motionMs("--dur-fast"), easing });
      return () => growing.cancel();
    }
    // Se cierra: se achica y se desvanece, y recién después se quita
    el.classList.remove("toque-picker--in");
    if (reduced) {
      setShown(false);
      return;
    }
    const folding = el.animate([unfolded, folded], { duration: motionMs("--dur-press"), easing: "ease-in", fill: "forwards" });
    folding.onfinish = () => setShown(false);
    return () => folding.cancel();
  }, [open]);

  if (!shown) return null;
  return (
    <div className="toque-picker" ref={panel}>
      <p className="muted small">Mandale un toque: le llega un aviso y lo ve en sus Toques.</p>
      <ReactionPicker onPick={onPick} label="Elegí un toque" toque />
    </div>
  );
}
