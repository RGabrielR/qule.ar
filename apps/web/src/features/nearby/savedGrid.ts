import type { NearbyPerson } from "../../api";

/**
 * Las primeras personas de la última grilla, guardadas en este dispositivo: al abrir la app, Gente aparece al
 * instante con lo último que viste y se actualiza por detrás.
 *
 * Se guarda lo mínimo para dibujar la ficha: nombre y dirección de la foto (para verla hay que tener la sesión
 * abierta). Nunca la distancia, la edad, quién está en línea o "para ya" ni tus favoritos: son datos delicados y, además,
 * serían viejos. Se borra al cerrar sesión y vence a las 24 horas.
 */
const KEY = "mortero:gente";
const MAX_AGE_MS = 24 * 3_600_000;
/** Lo que entra en la primera pantalla, con algo de margen. */
const MAX_PEOPLE = 24;

type SavedPerson = Pick<NearbyPerson, "id" | "name" | "photo" | "coverPhoto" | "blur" | "photoAi">;
/** `hideExplicit`: si tenías tapadas las fotos explícitas. Si lo cambiaste, lo guardado ya no sirve. */
type GridKey = { userId: string; query: string; hideExplicit: boolean };
type SavedGrid = GridKey & { at: number; people: SavedPerson[] };

function read(): SavedGrid | null {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "null") as SavedGrid | null;
    return saved && Array.isArray(saved.people) ? saved : null;
  } catch {
    return null;
  }
}

function write(saved: SavedGrid) {
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    // Sin lugar o sin permiso para guardar: Gente carga como siempre
    forgetSavedGrid();
  }
}

export function forgetSavedGrid() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nada guardado
  }
}

export function saveGrid({ userId, query, hideExplicit }: GridKey, people: NearbyPerson[]) {
  if (!people.length) return forgetSavedGrid();
  write({
    userId, query, hideExplicit, at: Date.now(),
    people: people.slice(0, MAX_PEOPLE).map(({ id, name, photo, coverPhoto, blur, photoAi }) => ({ id, name, photo, coverPhoto, blur, photoAi })),
  });
}

/** Lo guardado, si es de esta cuenta, de estos filtros y de hoy. */
export function loadSavedGrid({ userId, query, hideExplicit }: GridKey): NearbyPerson[] | null {
  const saved = read();
  if (!saved) return null;
  const age = Date.now() - saved.at;
  if (saved.userId !== userId || !(age >= 0 && age < MAX_AGE_MS)) {
    forgetSavedGrid();
    return null;
  }
  if (saved.query !== query || saved.hideExplicit !== hideExplicit) return null;
  return saved.people.map((person) => ({ ...person, age: null, online: false, recent: false, distance: null, favorite: false }));
}

/** Al bloquear a alguien, no vuelve a aparecer ni un instante. */
export function dropFromSavedGrid(personId: string) {
  const saved = read();
  if (saved?.people.some((p) => p.id === personId)) write({ ...saved, people: saved.people.filter((p) => p.id !== personId) });
}
