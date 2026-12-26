import { useEffect, useRef, type RefObject } from "react";

/** Hasta cuánto se puede ampliar, y a cuánto lleva un doble toque. */
const MAX_SCALE = 4;
const DOUBLE_TAP_SCALE = 2.5;
/** Dos toques valen como doble toque si están así de cerca en tiempo (ms) y lugar (px). */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_PX = 30;
const MOVE_TOLERANCE = 8;

type Point = { x: number; y: number };
type View = { scale: number; x: number; y: number };

/**
 * Zoom de una foto a pantalla completa, como en la galería del celu: se amplía pellizcando (alrededor de los dedos)
 * o con doble toque (donde se tocó; otro doble toque vuelve), y ampliada se mueve con un dedo sin salirse de los
 * bordes. En la compu, doble clic y arrastrar con el mouse.
 *
 * Devuelve `zoomed`: mientras la foto está ampliada (o se está pellizcando), los otros gestos del visor (deslizar para
 * cerrar, pasar de foto) tienen que hacerse a un lado. `resetKey`: al cambiar, vuelve al tamaño normal (otra foto).
 * `scrolls`: la zona se desplaza con el dedo (una lista de fotos); con dos dedos o la foto ampliada, no.
 */
export function usePinchZoom({ stage, target, resetKey, scrolls = false }: {
  /** Donde se apoyan los dedos. */
  stage: RefObject<HTMLElement | null>;
  /** Lo que se amplía (la foto que se ve): se busca en cada gesto, porque en un álbum cambia. */
  target: () => HTMLElement | null;
  resetKey?: unknown;
  scrolls?: boolean;
}) {
  const zoomed = useRef(false);
  const view = useRef<View>({ scale: 1, x: 0, y: 0 });
  const targetRef = useRef(target);
  targetRef.current = target;

  useEffect(() => {
    const area = stage.current;
    if (!area) return;
    const pointers = new Map<number, Point>();
    let pinch: { distance: number; mid: Point; start: View } | null = null;
    let pan: { from: Point; start: View; moved: boolean } | null = null;
    let lastTap: { t: number; x: number; y: number } | null = null;
    let lastPointerType = "";

    const el = () => targetRef.current();
    const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const apply = (v: View, animate = false) => {
      view.current = v;
      zoomed.current = v.scale > 1.01;
      const node = el();
      if (!node) return;
      node.classList.toggle("zoomable--settle", animate && !reduced());
      node.style.transform = v.scale === 1 && !v.x && !v.y ? "" : `translate(${v.x}px, ${v.y}px) scale(${v.scale})`;
    };
    /** El centro de la foto sin ampliar, en la pantalla, y su tamaño. */
    const box = () => {
      const node = el();
      if (!node) return null;
      const r = node.getBoundingClientRect();
      const { scale, x, y } = view.current;
      const width = r.width / scale;
      const height = r.height / scale;
      return { cx: r.left + r.width / 2 - x, cy: r.top + r.height / 2 - y, width, height };
    };
    /** Que la foto ampliada no deje ver el fondo de los costados (si es más grande que la pantalla). */
    const clamp = (v: View): View => {
      const b = box();
      if (!b) return v;
      const scale = Math.min(MAX_SCALE, Math.max(1, v.scale));
      // En una lista, el lugar de la foto es su recuadro y no la pantalla entera (abajo está quién la mandó)
      const frame = ((scrolls && el()?.parentElement) || area).getBoundingClientRect();
      const within = (at: number, center: number, size: number, from: number, to: number) =>
        size <= to - from ? 0 : Math.min(from - center + size / 2, Math.max(to - center - size / 2, at));
      return {
        scale,
        x: within(v.x, b.cx, b.width * scale, frame.left, frame.right),
        y: within(v.y, b.cy, b.height * scale, frame.top, frame.bottom),
      };
    };
    /** Amplía a `scale` dejando quieto el punto `p` de la pantalla. */
    const zoomAt = (p: Point, scale: number, from: View): View => {
      const b = box();
      if (!b) return from;
      // El punto de la foto que está bajo p (en coordenadas de la foto sin ampliar, desde su centro)
      const fx = (p.x - b.cx - from.x) / from.scale;
      const fy = (p.y - b.cy - from.y) / from.scale;
      return { scale, x: p.x - b.cx - fx * scale, y: p.y - b.cy - fy * scale };
    };
    const midpoint = (): Point => {
      const [a, b] = [...pointers.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    };
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };

    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest("button, a, video")) return;
      lastPointerType = e.pointerType;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        // Arranca un pellizco: desde ya, los demás gestos se hacen a un lado
        pan = null;
        zoomed.current = true;
        pinch = { distance: spread(), mid: midpoint(), start: view.current };
        try { area.setPointerCapture(e.pointerId); } catch { /* ya no está */ }
      } else if (pointers.size === 1) {
        pan = { from: { x: e.clientX, y: e.clientY }, start: view.current, moved: false };
        if (view.current.scale > 1.01) try { area.setPointerCapture(e.pointerId); } catch { /* ya no está */ }
      }
    };
    const move = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pinch && pointers.size >= 2) {
        // Un poco más chica o más grande que el tope se permite mientras se pellizca (como una goma)
        const wanted = pinch.start.scale * (spread() / pinch.distance);
        const scale = wanted < 1 ? 1 - (1 - wanted) * 0.4 : wanted > MAX_SCALE ? MAX_SCALE + (wanted - MAX_SCALE) * 0.3 : wanted;
        const at = zoomAt(pinch.mid, scale, pinch.start);
        const m = midpoint();
        apply({ scale, x: at.x + m.x - pinch.mid.x, y: at.y + m.y - pinch.mid.y });
        return;
      }
      if (pan) {
        const dx = e.clientX - pan.from.x;
        const dy = e.clientY - pan.from.y;
        if (Math.hypot(dx, dy) > MOVE_TOLERANCE) pan.moved = true;
        // Ampliada, un dedo la mueve
        if (pan.start.scale > 1.01) apply({ ...pan.start, x: pan.start.x + dx, y: pan.start.y + dy });
      }
    };
    const up = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (pinch) {
        if (pointers.size < 2) {
          pinch = null;
          // Al soltar, vuelve a los topes y a los bordes
          apply(clamp(view.current), true);
          // El dedo que queda sigue moviendo la foto
          const rest = [...pointers.values()][0];
          pan = rest ? { from: rest, start: view.current, moved: true } : null;
        }
        return;
      }
      const wasPan = pan;
      pan = null;
      if (wasPan?.moved) {
        if (wasPan.start.scale > 1.01) apply(clamp(view.current), true);
        return;
      }
      // Toque: si es el segundo seguido, amplía donde se tocó (o vuelve al tamaño normal). Con el mouse va por dblclick
      if (e.pointerType === "mouse") return;
      const now = e.timeStamp;
      if (lastTap && now - lastTap.t < DOUBLE_TAP_MS && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < DOUBLE_TAP_PX) {
        lastTap = null;
        toggle({ x: e.clientX, y: e.clientY });
      } else {
        lastTap = { t: now, x: e.clientX, y: e.clientY };
      }
    };
    const cancel = (e: PointerEvent) => {
      pointers.delete(e.pointerId);
      if (pointers.size < 2 && pinch) {
        pinch = null;
        apply(clamp(view.current), true);
      }
      pan = null;
    };
    const toggle = (p: Point) => {
      if (view.current.scale > 1.01) apply({ scale: 1, x: 0, y: 0 }, true);
      else apply(clamp(zoomAt(p, DOUBLE_TAP_SCALE, view.current)), true);
    };
    // En la compu: doble clic (el doble toque del dedo ya lo cuenta pointerup)
    const dblclick = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest("button, a, video")) return;
      if (lastPointerType !== "mouse") return;
      toggle({ x: e.clientX, y: e.clientY });
    };

    // Sin esto, el navegador toma el gesto para desplazar la lista y corta el pellizco. Con un dedo y la foto en su
    // tamaño, la lista se mueve como siempre
    const hold = (e: TouchEvent) => {
      if ((e.touches.length > 1 || zoomed.current) && e.cancelable) e.preventDefault();
    };

    if (scrolls) area.addEventListener("touchmove", hold, { passive: false });
    area.addEventListener("pointerdown", down);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", up);
    area.addEventListener("pointercancel", cancel);
    area.addEventListener("dblclick", dblclick);
    return () => {
      area.removeEventListener("touchmove", hold);
      area.removeEventListener("pointerdown", down);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", up);
      area.removeEventListener("pointercancel", cancel);
      area.removeEventListener("dblclick", dblclick);
    };
  }, [stage, scrolls]);

  // Otra foto: vuelve al tamaño normal
  useEffect(() => {
    view.current = { scale: 1, x: 0, y: 0 };
    zoomed.current = false;
    for (const node of stage.current?.querySelectorAll<HTMLElement>(".zoomable") ?? []) {
      node.classList.remove("zoomable--settle");
      node.style.transform = "";
    }
  }, [resetKey, stage]);

  return { zoomed };
}
