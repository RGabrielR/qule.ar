import { useEffect, type RefObject } from "react";
import { motionMs } from "../../motion";

const MOVE_TOLERANCE = 10;
/** Cuánto hay que tirar (o qué tan rápido, en px/ms) para que se cierre al soltar. */
const DISMISS_AT = 110;
const DISMISS_SPEED = 0.6;

type Parts = {
  /** Donde se apoya el dedo. */
  stage: RefObject<HTMLElement | null>;
  /** Lo que sigue al dedo (la foto). */
  photo: RefObject<HTMLElement | null>;
  /** Lo que se va aclarando mientras se tira: el fondo y la barra de arriba. */
  fade: RefObject<HTMLElement | null>[];
  onDismiss: () => void;
  /** Lugares donde el arrastre no es para cerrar (por ejemplo, la barra de controles de un video). */
  skip?: (target: Element, y: number) => boolean;
  /** Mientras devuelva true (la foto está ampliada o se está pellizcando), deslizar no cierra. */
  blocked?: () => boolean;
};

/**
 * Cerrar una foto a pantalla completa deslizándola para arriba o para abajo, como en las apps de mensajería (en iOS
 * y en Android): la foto sigue al dedo y se achica un poco, el fondo se aclara, y al soltar se va (si se tiró lo
 * suficiente o rápido) o vuelve a su lugar. Con el mouse no: ahí está el botón de cerrar.
 */
export function useSwipeToDismiss({ stage, photo, fade, onDismiss, skip, blocked }: Parts) {
  useEffect(() => {
    const area = stage.current;
    if (!area) return;
    const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let drag: { id: number; x: number; y: number; active: boolean; samples: { t: number; y: number }[] } | null = null;

    const paint = (dx: number, dy: number) => {
      const el = photo.current;
      if (!el) return;
      const pulled = Math.abs(dy);
      el.style.translate = dy || dx ? `${dx * 0.5}px ${dy}px` : "";
      el.style.scale = pulled ? String(1 - Math.min(pulled / 900, 0.25)) : "";
      for (const ref of fade) if (ref.current) ref.current.style.opacity = pulled ? String(1 - Math.min(pulled / 380, 0.85)) : "";
    };

    const settle = (dy: number, dx: number) => {
      const el = photo.current;
      const duration = reduced() ? 0 : motionMs("--dur-base");
      const easing = getComputedStyle(document.documentElement).getPropertyValue("--ease-sheet").trim() || "ease-out";
      if (!el || !duration) return paint(0, 0);
      // Vuelve a su lugar desde donde quedó
      el.animate([{ translate: `${dx * 0.5}px ${dy}px`, scale: String(1 - Math.min(Math.abs(dy) / 900, 0.25)) }, { translate: "0 0", scale: "1" }], { duration, easing });
      for (const ref of fade) ref.current?.animate([{ opacity: ref.current.style.opacity || "1" }, { opacity: "1" }], { duration, easing });
      paint(0, 0);
    };

    const dismiss = (dy: number, dx: number) => {
      const el = photo.current;
      const duration = reduced() ? 0 : motionMs("--dur-base");
      if (!el || !duration) return onDismiss();
      // Se va para el lado que se tiró, terminando de aclararse
      const away = Math.sign(dy) * window.innerHeight * 0.6;
      const out = el.animate(
        [{ translate: `${dx * 0.5}px ${dy}px`, opacity: 1 }, { translate: `${dx * 0.5}px ${dy + away}px`, opacity: 0 }],
        { duration, easing: "ease-in", fill: "forwards" },
      );
      for (const ref of fade) ref.current?.animate([{ opacity: ref.current.style.opacity || "1" }, { opacity: "0" }], { duration, easing: "ease-in", fill: "forwards" });
      out.onfinish = onDismiss;
    };

    const down = (e: PointerEvent) => {
      // Un segundo dedo es para pellizcar: lo que se venía arrastrando vuelve a su lugar
      if (drag && drag.id !== e.pointerId) {
        const { active, x, y } = drag;
        drag = null;
        if (active) settle(e.clientY - y, e.clientX - x);
        return;
      }
      if (blocked?.()) return;
      if (!e.isPrimary || e.pointerType === "mouse" || !(e.target instanceof Element)) return;
      if (e.target.closest("button, a") || skip?.(e.target, e.clientY)) return;
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, active: false, samples: [{ t: e.timeStamp, y: e.clientY }] };
    };
    const move = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      if (blocked?.()) {
        const { active, x, y } = drag;
        drag = null;
        if (active) settle(e.clientY - y, e.clientX - x);
        return;
      }
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      if (!drag.active) {
        // De costado no es para cerrar
        if (Math.abs(dx) > MOVE_TOLERANCE && Math.abs(dx) > Math.abs(dy)) {
          drag = null;
          return;
        }
        if (Math.abs(dy) < MOVE_TOLERANCE) return;
        drag.active = true;
        area.setPointerCapture(e.pointerId);
      }
      drag.samples = [...drag.samples, { t: e.timeStamp, y: e.clientY }].slice(-5);
      paint(dx, dy);
    };
    const up = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const { active, samples, x, y } = drag;
      drag = null;
      if (!active) return;
      const dx = e.clientX - x;
      const dy = e.clientY - y;
      const first = samples[0];
      const speed = e.timeStamp > first.t ? (e.clientY - first.y) / (e.timeStamp - first.t) : 0;
      // Se cierra si se tiró bastante, o rápido para el mismo lado que se venía tirando
      if (Math.abs(dy) > DISMISS_AT || (Math.abs(speed) > DISMISS_SPEED && Math.sign(speed) === Math.sign(dy))) dismiss(dy, dx);
      else settle(dy, dx);
    };
    const cancel = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const { active, x, y } = drag;
      drag = null;
      if (active) settle(e.clientY - y, e.clientX - x);
    };

    area.addEventListener("pointerdown", down);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", up);
    area.addEventListener("pointercancel", cancel);
    return () => {
      area.removeEventListener("pointerdown", down);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", up);
      area.removeEventListener("pointercancel", cancel);
    };
    // Las refs no cambian; onDismiss se lee al soltar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
