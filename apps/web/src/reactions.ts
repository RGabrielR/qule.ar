/**
 * Las reacciones de qule.ar: sirven para los toques y para reaccionar a mensajes. Los íconos están en public/reacciones.
 * Son animadas: `parts` son las piezas del dibujo, de atrás hacia adelante, que se mueven por separado en styles.css.
 * Cada pieza es el mismo archivo con su id (<kind>.svg#<pieza>), que se muestra solo; sin id, es el ícono entero y
 * quieto. Con <use> no sirve: Safari no pinta los degradés de un archivo externo.
 */
export const REACTIONS = [
  { kind: "hola", label: "Hola", parts: ["mate", "humo", "humito"] },
  { kind: "fuego", label: "Fuego", parts: ["llama", "brasa"] },
  { kind: "rayo", label: "Rayo", parts: ["rayo", "brillo"] },
  { kind: "lengua", label: "Lengua", parts: ["lengua", "labios"] },
  { kind: "ojitos", label: "Te miro", parts: ["ojos", "pupilas"] },
  { kind: "ganas", label: "Con ganas", parts: ["cuernos", "cara", "cejas"] },
  { kind: "durazno", label: "Durazno", parts: ["fruta", "hoja"] },
  { kind: "corazon", label: "Corazón", parts: ["corazon"] },
  { kind: "enamorado", label: "Enamorado", parts: ["cara", "izquierdo", "derecho"] },
] as const;

/** Para reaccionar a mensajes: los mismos, más la risa (que no se manda como toque). */
export const MESSAGE_REACTIONS = [...REACTIONS, { kind: "risa", label: "Jaja", parts: ["mate", "izquierda", "derecha"] }] as const;

/**
 * Las de Año Nuevo: se ofrecen el 31/12 y el 1/1 (isNewYear), solo para mensajes, y después se siguen viendo donde
 * quedaron.
 */
export const NEW_YEAR_REACTIONS = [
  { kind: "brindis", label: "Brindis", parts: ["izquierda", "derecha", "chispas"] },
  { kind: "destape", label: "Destape", parts: ["botella", "espuma", "corcho"] },
  { kind: "fuegos", label: "Fuegos artificiales", parts: ["grande", "chico"] },
  { kind: "doce", label: "Las doce", parts: ["reloj", "aguja", "rayitas"] },
] as const;

/** Las piezas de una reacción animada, o null si es un dibujo quieto (las retiradas). */
export const reactionParts = (kind: string): readonly string[] | null =>
  [...MESSAGE_REACTIONS, ...NEW_YEAR_REACTIONS].find((r) => r.kind === kind)?.parts ?? null;

/** Ya no se pueden elegir, pero quedan en mensajes y toques viejos. */
const RETIRED_REACTIONS = [{ kind: "chispa", label: "Chispa" }, { kind: "gotas", label: "Gotitas" }] as const;

export type ReactionKind = (typeof REACTIONS)[number]["kind"];
export type ReactionSummary = { kind: string; by: string[] };

declare const __REACTIONS_VERSION__: string;
/** Con la versión de los dibujos (ver vite.config.ts): el servidor deja guardarla para siempre. */
export const reactionSrc = (kind: string) => `/reacciones/${kind}.svg?v=${__REACTIONS_VERSION__}`;
/** El rayo en contorno del botón de toque, cuando todavía no mandaste ninguno. */
export const TOQUE_SRC = reactionSrc("toque");
export const reactionLabel = (kind: string) => [...MESSAGE_REACTIONS, ...NEW_YEAR_REACTIONS, ...RETIRED_REACTIONS].find((r) => r.kind === kind)?.label ?? kind;

let preloaded: HTMLImageElement[] | undefined;
/**
 * Baja todos los dibujos al abrir la app, por detrás, para que aparezcan al toque en los mensajes y en el selector. Son
 * chicos (unos 22 KB entre todos) y se bajan una vez. Quedan a mano mientras la app está abierta.
 */
export function preloadReactions() {
  preloaded ??= ["toque", ...[...MESSAGE_REACTIONS, ...NEW_YEAR_REACTIONS, ...RETIRED_REACTIONS].map((r) => r.kind)].map((kind) => {
    const img = new Image();
    img.fetchPriority = "low";
    img.src = reactionSrc(kind);
    return img;
  });
}
