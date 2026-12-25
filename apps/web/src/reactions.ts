/** Las reacciones de qule.ar: sirven para los toques y para reaccionar a mensajes. Los íconos están en public/reacciones. */
export const REACTIONS = [
  { kind: "hola", label: "Hola" },
  { kind: "fuego", label: "Fuego" },
  { kind: "rayo", label: "Rayo" },
  { kind: "lengua", label: "Lengua" },
  { kind: "ojitos", label: "Te miro" },
  { kind: "ganas", label: "Con ganas" },
  { kind: "durazno", label: "Durazno" },
  { kind: "corazon", label: "Corazón" },
  { kind: "enamorado", label: "Enamorado" },
] as const;

/** Para reaccionar a mensajes: los mismos, más la risa (que no se manda como toque). */
export const MESSAGE_REACTIONS = [...REACTIONS, { kind: "risa", label: "Jaja" }] as const;

/**
 * Las de Año Nuevo: se ofrecen el 31/12 y el 1/1 (isNewYear), solo para mensajes, y después se siguen viendo donde
 * quedaron. Son animadas: `parts` son las piezas del dibujo, de atrás hacia adelante, que se mueven por separado en
 * styles.css. Cada pieza es el mismo archivo con su id (<kind>.svg#<pieza>), que se muestra solo; sin id, es el ícono
 * entero y quieto. Con <use> no sirve: Safari no pinta los degradés de un archivo externo.
 */
export const NEW_YEAR_REACTIONS = [
  { kind: "brindis", label: "Brindis", parts: ["izquierda", "derecha", "chispas"] },
  { kind: "destape", label: "Destape", parts: ["botella", "espuma", "corcho"] },
  { kind: "fuegos", label: "Fuegos artificiales", parts: ["grande", "chico"] },
  { kind: "doce", label: "Las doce", parts: ["reloj", "aguja", "rayitas"] },
] as const;

/** Las piezas de una reacción animada, o null si es un dibujo quieto. */
export const reactionParts = (kind: string): readonly string[] | null => NEW_YEAR_REACTIONS.find((r) => r.kind === kind)?.parts ?? null;

/** Ya no se pueden elegir, pero quedan en mensajes y toques viejos. */
const RETIRED_REACTIONS = [{ kind: "chispa", label: "Chispa" }, { kind: "gotas", label: "Gotitas" }] as const;

export type ReactionKind = (typeof REACTIONS)[number]["kind"];
export type ReactionSummary = { kind: string; by: string[] };

export const reactionSrc = (kind: string) => `/reacciones/${kind}.svg`;
export const reactionLabel = (kind: string) => [...MESSAGE_REACTIONS, ...NEW_YEAR_REACTIONS, ...RETIRED_REACTIONS].find((r) => r.kind === kind)?.label ?? kind;
