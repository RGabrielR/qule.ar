import { useEffect, useState } from "react";
import { MAX_TIMING_MS, MAX_TIMINGS, type TimedScreen, type Timing } from "@mortero/shared/timings";
import { isStandalone } from "../../iosInstall";

// Cuánto tarda en aparecer cada pantalla, para saber si la app anda lenta de verdad (docs/NUMEROS.md). Se manda el nombre
// de la pantalla y los milisegundos, sin la sesión: el servidor no sabe de quién son.

/** Con una de cada cinco veces que se abre la app alcanza para el promedio, y son menos pedidos. */
const SAMPLE = 0.2;
/** Un toque de hace más que esto no es el que abrió la pantalla (por ejemplo, si se llegó con Atrás). */
const TAP_MS = 1_000;

const sampled = Math.random() < SAMPLE;
let opened = false;
let lastTap = -Infinity;
/** Cuándo se fue la app a segundo plano: lo que se dibujó recién al volver no se cuenta. */
let hiddenAt = document.visibilityState === "hidden" ? 0 : -Infinity;
let waiting: Timing[] = [];

function send() {
  if (!waiting.length) return;
  const timings = waiting;
  waiting = [];
  // credentials: "omit" es lo que lo hace anónimo: no viaja la cookie de la sesión
  void fetch("/api/timings", {
    method: "POST", credentials: "omit", keepalive: true,
    headers: { "content-type": "application/json" }, body: JSON.stringify({ timings }),
  }).catch(() => {});
}

if (sampled) {
  for (const event of ["click", "touchend"]) {
    window.addEventListener(event, () => { lastTap = performance.now(); }, { capture: true, passive: true });
  }
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "hidden") return;
    hiddenAt = performance.now();
    send();
  });
}

function record(screen: TimedScreen, start: number) {
  const ms = Math.round(performance.now() - start);
  if (hiddenAt >= start || ms > MAX_TIMING_MS || waiting.length >= MAX_TIMINGS) return;
  waiting.push({ screen, ms });
}

/** Mide desde que se tocó (o se abrió la app) hasta que `ready`: la pantalla ya muestra lo suyo. */
export function useScreenTiming(screen: Exclude<TimedScreen, `abrir-${string}`>, ready: boolean) {
  const [start] = useState(() => {
    const now = performance.now();
    // 0: el momento en que el navegador empezó a abrir la página
    return !opened ? 0 : now - lastTap < TAP_MS ? lastTap : now;
  });
  useEffect(() => {
    if (!sampled || !ready) return;
    // Dos cuadros: el primero lo dibuja y el segundo confirma que ya se vio
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (start > 0) record(screen, start);
        else if (!opened) record(isStandalone() ? "abrir-app" : "abrir-web", 0);
        opened = true;
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [ready, screen, start]);
}
