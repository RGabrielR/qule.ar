import type { ZodiacSign } from "@mortero/shared/zodiac";
import type { HasPlace } from "../place/hasPlace";

export type Filters = {
  ageMin?: number; ageMax?: number;
  heightMin?: number; heightMax?: number;
  weightMin?: number; weightMax?: number;
  bodyType: string[]; position: string[]; tribes: string[]; lookingFor: string[]; kinks: string[]; relationship: string[]; hasPlace: HasPlace[]; zodiacSign: ZodiacSign[];
  online: boolean; withPhoto: boolean; favorites: boolean;
  /** Distancia máxima en km (una parada de DISTANCE_STEPS); sin valor es "sin límite". Solo en Gente. */
  maxKm?: number;
};

export const EMPTY: Filters = { bodyType: [], position: [], tribes: [], lookingFor: [], kinks: [], relationship: [], hasPlace: [], zodiacSign: [], online: false, withPhoto: false, favorites: false };
const STORE_KEY = "mortero:filtros";
let memoryFilters: Filters | undefined;

export function loadFilters(): Filters {
  if (memoryFilters) return memoryFilters;
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? { ...EMPTY, ...JSON.parse(raw) } : EMPTY;
  } catch {
    return EMPTY;
  }
}

export function saveFilters(f: Filters) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(f));
  } catch {
    memoryFilters = f;
  }
}
