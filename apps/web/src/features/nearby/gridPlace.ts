// Dónde quedó Gente en cada paso del historial, para volver ahí desde un perfil.
//
// Va en sessionStorage y no solo en memoria: con muchas fotos cargadas, el celular puede recargar la app mientras se mira
// un perfil, y al volver arrancaba de arriba. No guarda a las personas, solo cuántas había y a qué altura; se borra al
// cerrar la pestaña.

export type GridPlace = { userId: string; query: string; top: number; count: number };

const KEY = "mortero:gente-lugar";
const LIMIT = 20;
/** Cuántas personas se vuelven a pedir como mucho para llegar al lugar, si la app se recargó. */
const MAX_COUNT = 1200;

const isPlace = (p: unknown): p is GridPlace => {
  const { userId, query, top, count } = (p ?? {}) as GridPlace;
  return typeof userId === "string" && typeof query === "string" && Number.isFinite(top) && Number.isFinite(count);
};

function read() {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(KEY) || "[]");
    return new Map((Array.isArray(saved) ? saved : []).filter((x): x is [string, GridPlace] =>
      Array.isArray(x) && typeof x[0] === "string" && isPlace(x[1])).map(([entry, p]) => [entry, { ...p, count: Math.min(p.count, MAX_COUNT) }]));
  } catch {
    return new Map<string, GridPlace>();
  }
}

const places = read();

export const gridPlace = (entry: string) => places.get(entry);

export function saveGridPlace(entry: string, place: GridPlace) {
  places.delete(entry);
  places.set(entry, place);
  if (places.size > LIMIT) places.delete(places.keys().next().value!);
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...places]));
  } catch {
    /* sin almacenamiento: se recuerda igual mientras la app no se recargue */
  }
}
