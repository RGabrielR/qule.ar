import { loadFilters, saveFilters } from "./filters";

export type QuickFilterKey = "tribes" | "lookingFor";

export function applyQuickFilter(key: QuickFilterKey, value: string) {
  saveFilters({ ...loadFilters(), [key]: [value] });
}

export const QUICK_FILTER_LABEL: Record<QuickFilterKey, (value: string) => string> = {
  tribes: (tribe) => `Ver gente de la tribu ${tribe}`,
  lookingFor: (lookingFor) => `Ver gente que busca ${lookingFor}`,
};
