/** Para qué sirve cada mensaje del buzón de sugerencias. */
export const SUGGESTION_KINDS = ["error", "mejora", "idea"] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];

export const SUGGESTION_LABELS: Record<SuggestionKind, string> = {
  error: "Algo no anda",
  mejora: "Una mejora",
  idea: "Una idea nueva",
};

export const SUGGESTION_MIN = 10;
export const SUGGESTION_MAX = 2000;
export const SUGGESTION_TITLE_MAX = 120;
