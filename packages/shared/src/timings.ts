// Cuánto tarda en aparecer cada pantalla (ver apps/api/src/timings.ts y docs/NUMEROS.md). Solo números: sin quién.

/** "abrir-app" es la app instalada; "abrir-web", en el navegador. El resto, desde el toque hasta que se ve el contenido. */
export const TIMED_SCREENS = ["abrir-app", "abrir-web", "gente", "grupos", "mensajes", "yo", "chat", "chat-grupo"] as const;
export type TimedScreen = (typeof TIMED_SCREENS)[number];

/** Los tramos en los que se suma cada medición, en milisegundos. Las metas tienen que ser uno de ellos. */
export const TIMING_STEPS = [100, 200, 300, 500, 750, 1000, 1500, 2000, 3000, 5000, 10_000, 60_000] as const;
export const MAX_TIMING_MS = 60_000;
export const MAX_TIMINGS = 40;

export const timingGoal = (screen: TimedScreen) => (screen.startsWith("abrir") ? 1000 : 200);

/** Una medición, como la manda la app. */
export type Timing = { screen: TimedScreen; ms: number };

/**
 * Lo que se muestra de una pantalla: cuántas veces se midió, cuántas llegaron a la meta y en cuánto apareció 9 de cada
 * 10 veces. null: se midió tan pocas veces que no dice nada.
 */
export type TimingSummary = { screen: TimedScreen; goal: number; result: { n: number; of: number; most: number } | null };
