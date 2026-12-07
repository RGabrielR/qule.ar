/**
 * Los Wrapped de qule.ar: una votación de 24 horas, arriba de Gente, con categorías elegidas por la comunidad.
 * Los resultados se anuncian en las redes de qule.ar. Ver la discusión en GitHub y apps/api/src/wrapped.ts.
 *
 * Las opciones de cada categoría se eligen en la discusión #349. Mientras una categoría tenga menos de dos opciones,
 * la votación no se muestra.
 */
/** `by`: de quién es el disco o el tema (se muestra más chico, al lado). */
export type WrappedOption = { id: string; label: string; by?: string };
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
  // Nominadas elegidas en la discusión #349, con lo que propuso la gente en X. Todo salió en 2026.
  categories: [
    {
      id: "mama-del-pop", title: "Mamá del pop",
      options: [
        { id: "madonna", label: "Madonna" },
        { id: "lali", label: "Lali" },
        { id: "ariana-grande", label: "Ariana Grande" },
        { id: "charli-xcx", label: "Charli XCX" },
      ],
    },
    {
      id: "discazo", title: "Discazo del año",
      options: [
        { id: "confessions-ii", label: "Confessions II", by: "Madonna" },
        { id: "petal", label: "petal", by: "Ariana Grande" },
        { id: "bailar-o-morir", label: "Bailar o morir", by: "BOM" },
        { id: "music-fashion-film", label: "Music, Fashion, Film", by: "Charli XCX" },
      ],
    },
    {
      id: "temazo", title: "Es un temazo",
      options: [
        { id: "en-italia", label: "En Italia", by: "BOM" },
        { id: "danceteria", label: "Danceteria", by: "Madonna" },
        { id: "nicole-kidman", label: "Nicole Kidman", by: "ADÉLA" },
        { id: "dance", label: "Dance…", by: "Slayyyter" },
      ],
    },
    {
      id: "tema-para-llorar", title: "Tema para llorar en el bondi",
      options: [
        { id: "hate-that-i-made-you-love-me", label: "hate that i made you love me", by: "Ariana Grande" },
        { id: "the-cure", label: "The Cure", by: "Olivia Rodrigo" },
        { id: "patient-zero", label: "Patient Zero", by: "Taylor Swift" },
      ],
    },
    {
      id: "fiesta", title: "Fiesta del año",
      options: [
        { id: "pop-hereje", label: "Pop Hereje" },
        { id: "target", label: "Target" },
        { id: "plop", label: "Plop" },
        { id: "club-69", label: "Club 69" },
      ],
    },
    {
      id: "icono-gay-revelacion", title: "Ícono gay revelación",
      options: [
        { id: "slayyyter", label: "Slayyyter" },
        { id: "adela", label: "ADÉLA" },
      ],
    },
  ],
};

/** Lista para votar: todas las categorías tienen al menos dos opciones. */
export const wrappedReady = (e: WrappedEdition) => e.categories.length > 0 && e.categories.every((c) => c.options.length >= 2);

/** En qué momento está la votación. */
export function wrappedPhase(e: WrappedEdition, now = Date.now()): "soon" | "open" | "closed" {
  if (now < Date.parse(e.startsAt)) return "soon";
  return now < Date.parse(e.endsAt) ? "open" : "closed";
}
