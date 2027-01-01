import { useEffect, useEffectEvent, useState } from "react";

/**
 * Volver (el botón o el gesto del celu, la flecha del navegador) cierra la ventana que está abierta en vez de sacarte
 * de la pantalla con lo que estabas escribiendo.
 *
 * Abrir una ventana suma un paso al historial con una marca propia. Es el mismo lugar para el router (misma key, misma
 * dirección): nadie más se entera. Al volver se saca ese paso y se cierra la ventana; si se cerró con la cruz, el paso
 * lo sacamos nosotros.
 */
type Step = { mark: string; key: unknown; idx: unknown; onBack: () => BackAnswer };

/** `"stay"`: no se cerró nada y seguimos igual. `"leave"`: no hay nada que cerrar, hay que salir de la pantalla. */
type BackAnswer = void | "stay" | "leave";

/** Lo que está abierto ahora, de abajo hacia arriba. */
let open: Step[] = [];
/** Pantallas que se reemplazaron con algo abierto encima (guardar, salir de un grupo): al volver, se saltean. */
const replaced = new Set<unknown>();
/** Un paso que sacamos nosotros: nadie tiene que reaccionar. */
let ours = 0;

const currentMark = () => (window.history.state as { step?: string } | null)?.step;
const currentKey = () => (window.history.state as { key?: string } | null)?.key;
const currentIdx = () => (window.history.state as { idx?: number } | null)?.idx;

function push(step: Step) {
  window.history.pushState({ ...window.history.state, step: step.mark }, "");
  open.push(step);
}

function onPop(event: PopStateEvent) {
  const mark = currentMark();
  const at = open.findIndex((step) => step.mark === mark);
  // Un paso de algo que ya no está abierto, o una pantalla reemplazada: se sigue de largo
  if ((mark && at < 0) || replaced.delete(currentKey())) {
    event.stopImmediatePropagation();
    window.history.back();
    return;
  }
  if (ours > 0) {
    ours -= 1;
    event.stopImmediatePropagation();
    return;
  }
  const closing = open.slice(at + 1).reverse();
  if (!closing.length) return;
  open = open.slice(0, at + 1);
  // Seguimos en la misma pantalla: el router no tiene nada para hacer
  if (closing[closing.length - 1].key === currentKey()) event.stopImmediatePropagation();
  const answers = closing.map((step) => {
    const answer = step.onBack();
    if (answer === "stay") push(step);
    return answer;
  });
  if (answers.every((answer) => answer === "leave")) window.history.back();
}

if (typeof window !== "undefined") {
  // Se recargó con algo abierto: ese paso ya no corresponde a nada
  if (currentMark()) window.history.replaceState({ ...window.history.state, step: undefined }, "");
  // Este archivo se carga antes de que arranque el router, así que le llega primero
  window.addEventListener("popstate", onPop);
}

function forget(step: Step) {
  if (!open.includes(step)) return;
  open = open.filter((other) => other !== step);
  if (currentMark() === step.mark) {
    ours += 1;
    window.history.back();
  } else if (currentIdx() === step.idx && currentKey() !== step.key) {
    replaced.add(step.key);
  }
}

/**
 * Cuántos pasos hay que volver para salir de la pantalla aunque haya algo abierto encima. Para `navigate(-stepsToLeave())`.
 */
export function stepsToLeave() {
  const steps = open.findIndex((step) => step.mark === currentMark()) + 1;
  if (steps) open = [];
  return steps + 1;
}

/**
 * Mientras `active` sea verdadero, volver llama a `onBack` en vez de cambiar de pantalla.
 */
export function useBackCloses(active: boolean, onBack: () => BackAnswer) {
  const handler = useEffectEvent(onBack);
  // Uno por ventana, para reconocer el paso aunque React monte dos veces en desarrollo
  const [pending] = useState<{ step?: Step; timer?: number }>({});

  useEffect(() => {
    if (!active) return;
    window.clearTimeout(pending.timer);
    if (!pending.step || !open.includes(pending.step)) {
      pending.step = { mark: Math.random().toString(36).slice(2), key: currentKey(), idx: currentIdx(), onBack: () => handler() };
      push(pending.step);
    }
    const step = pending.step;
    return () => {
      // En el próximo turno: si al cerrar se cambia de pantalla, el paso queda atrás y no hay nada que sacar
      pending.timer = window.setTimeout(() => forget(step));
    };
  }, [active, pending]);
}
