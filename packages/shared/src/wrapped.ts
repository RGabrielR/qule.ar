/**
 * Los Wrapped de qule.ar: una votación de 24 horas, arriba de Gente, con categorías elegidas por la comunidad.
 * Los resultados se anuncian en las redes de qule.ar. Ver la discusión en GitHub y apps/api/src/wrapped.ts.
 *
 * Las opciones de cada categoría se eligen en la discusión. Mientras una categoría tenga menos de dos opciones,
 * la votación no se muestra.
 */
export type WrappedOption = { id: string; label: string };
export type WrappedCategory = { id: string; title: string; options: WrappedOption[] };
export type WrappedEdition = {
  /** Identifica la edición: los votos de una no se mezclan con los de otra. */
  id: string;
  /** Desde y hasta cuándo se vota (24 horas). */
  startsAt: string;
  endsAt: string;
  categories: WrappedCategory[];
};

export const WRAPPED: WrappedEdition = {
  id: "2026",
  // Del viernes 18/12 a las 00:00 al sábado 19/12 a las 00:00, hora de Argentina. A confirmar en la discusión.
  startsAt: "2026-12-18T03:00:00Z",
  endsAt: "2026-12-19T03:00:00Z",
  categories: [
    { id: "mama-del-pop", title: "Mamá del pop", options: [] },
    { id: "discazo", title: "Discazo del año", options: [] },
    { id: "temazo", title: "Temazo del año", options: [] },
    { id: "chongo", title: "Chongo del año", options: [] },
    { id: "tema-para-llorar", title: "Tema para llorar en el bondi", options: [] },
    { id: "fiesta", title: "Fiesta del año", options: [] },
    { id: "icono-gay-revelacion", title: "Ícono gay revelación", options: [] },
  ],
};

/** Lista para votar: todas las categorías tienen al menos dos opciones. */
export const wrappedReady = (e: WrappedEdition) => e.categories.length > 0 && e.categories.every((c) => c.options.length >= 2);

/** En qué momento está la votación. */
export function wrappedPhase(e: WrappedEdition, now = Date.now()): "soon" | "open" | "closed" {
  if (now < Date.parse(e.startsAt)) return "soon";
  return now < Date.parse(e.endsAt) ? "open" : "closed";
}
